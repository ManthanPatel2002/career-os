'use client';

import { openFigures, achievementLine, dropFigure } from '@careeros/shared/dist/achievement-text';
import { checkAchievement, claimsIn } from '@careeros/shared/dist/evidence';
import { Sparkles, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { ACHIEVEMENT_CATEGORIES, type AchievementCategory } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { EvidenceLinks, linkInput, type EvidenceLink as Ref } from './evidence-links';
import { PROFILE_KEYS } from './profile-items';
import { Button, Card, Field, Input, Notice, PageHeader, Select, Textarea } from './ui';

interface Metric { claim: string; evidenceIndex?: number | null; basis?: string | null }
export interface AchievementForm {
  _id?: string;
  status?: 'draft' | 'ready';
  title: string;
  situation?: string | null;
  task?: string | null;
  action?: string | null;
  result?: string | null;
  date?: string | null;
  skills: string[];
  evidenceRefs: Ref[];
  metrics: Metric[];
  visibility: 'private' | 'shareable' | 'public';
  category?: AchievementCategory | null;
  employerId?: string | null;
  projectId?: string | null;
  line?: string | null;
}
export const BLANK: AchievementForm = { title: '', skills: [], evidenceRefs: [], metrics: [], visibility: 'private' };
export const VAULT_KEYS = [['achievements'], ['achievement'], ['skill-evidence'], ['timeline'], ['career-docs'], ['claims'], ['skill-matrix'], ['skill-gap'], ['capture'], ['journal']];

/** Remove a link and keep every number pointing at the right one. */
export function dropRef(refs: Ref[], metrics: Metric[], i: number): { refs: Ref[]; metrics: Metric[] } {
  return {
    refs: refs.filter((_, k) => k !== i),
    metrics: metrics.map((m) => (m.evidenceIndex == null || m.evidenceIndex < i ? m : { ...m, evidenceIndex: m.evidenceIndex === i ? null : m.evidenceIndex - 1 })),
  };
}

const BOXES = ['situation', 'task', 'action', 'result'] as const;
const ASKS: Record<(typeof BOXES)[number], string> = {
  situation: 'What was going on before you started?', task: 'What were you responsible for?', action: 'What did you do yourself?', result: 'What changed? Add a number only if you can prove it.',
};
/** Take a number out of every box. `left` is true when a word such as “doubled” has to be changed by hand. */
export function keepQualitative(f: AchievementForm, claim: string): { form: AchievementForm; left: boolean } {
  const next = { ...f, title: dropFigure(f.title, claim), metrics: f.metrics.filter((m) => m.claim !== claim) };
  for (const k of BOXES) next[k] = f[k] ? dropFigure(f[k]!, claim) : f[k];
  if (f.line) next.line = dropFigure(f.line, claim);
  return { form: next, left: [next.title, ...BOXES.map((k) => next[k] ?? '')].some((t) => t.includes(claim)) };
}
const found = (f: AchievementForm) => f.evidenceRefs.map((r) => r.found !== false);
const BETTER = /\b(improv\w*|faster|quicker|better|higher|lower|reduc\w*|increas\w*|sped up|optimi[sz]\w*|grew|fewer|less)\b/i;

/** What the page hands to the achievement form: a note, and where it belongs. Kept in this browser tab only, never in the address. */
export interface Start { note?: string; employerId?: string; projectId?: string }
const KEY = 'careeros.achievement';
export const startAchievement = (s: Start) => sessionStorage.setItem(KEY, JSON.stringify({ start: s }));

const LINES = [['shorter', 'Shorter'], ['technical', 'More technical'], ['manager', 'For a manager reader']] as const;

export function AchievementEditor({ item }: { item?: AchievementForm }) {
  const router = useRouter();
  const [f, setF] = useState<AchievementForm>({ ...BLANK, ...item, metrics: item?.metrics ?? [], evidenceRefs: item?.evidenceRefs ?? [], skills: item?.skills ?? [] });
  const [note, setNote] = useState('');
  const [questions, setQuestions] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [skill, setSkill] = useState('');
  const [fine, setFine] = useState(false);
  const proof = useRef<HTMLDivElement>(null);
  const isNew = !item?._id;
  const roles = useApi<any[]>(['items', 'experience'], '/profile/items?type=experience');
  const projects = useApi<any[]>(['items', 'project'], '/profile/items?type=project');
  const set = (v: Partial<AchievementForm>) => setF((x) => ({ ...x, ...v }));

  const shape = useAction((v: { note: string }) => api<any>('/evidence/assist', { body: { note: v.note } }), {
    onSuccess: (r) => {
      setQuestions(r.questions); setNotice(r.notice); setFine(false);
      setF((x) => {
        const next: AchievementForm = { ...x, ...r.draft, skills: [...new Set([...x.skills, ...(r.draft.skills ?? [])])], category: x.category ?? r.category };
        return { ...next, line: achievementLine(next, 'standard', openFigures(next, found(next))) || null };
      });
    },
  });
  // A note from the vault page, or what stood here before the page was left.
  const loaded = useRef(false);
  useEffect(() => {
    if (!isNew || loaded.current) return;
    loaded.current = true;
    const s = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { start?: Start; form?: AchievementForm; note?: string } | null;
    if (s?.start) {
      setF((x) => ({ ...x, employerId: s.start!.employerId ?? null, projectId: s.start!.projectId ?? null }));
      setNote(s.start.note ?? '');
      if ((s.start.note ?? '').trim().length >= 15) shape.mutate({ note: s.start.note! });
    } else if (s?.form) { setF(s.form); setNote(s.note ?? ''); }
  });
  const written = !!(note.trim() || f.title.trim() || BOXES.some((k) => f[k]?.trim()));
  const saved = useRef(false);
  useEffect(() => {
    if (isNew && loaded.current && !saved.current) { if (written) sessionStorage.setItem(KEY, JSON.stringify({ form: f, note })); else sessionStorage.removeItem(KEY); }
  }, [f, note, isNew, written]);

  const lines = useAction((style: string) => api<{ line: string; notice: string | null }>('/evidence/line', { body: { ...body(), style } }), { onSuccess: (r) => { set({ line: r.line }); if (r.notice) toast(r.notice); } });
  const body = () => ({
    title: f.title, situation: f.situation || null, task: f.task || null, action: f.action || null, result: f.result || null, skills: f.skills,
    evidenceRefs: f.evidenceRefs.map(linkInput), metrics: f.metrics.filter((m) => m.claim.trim()).map((m) => ({ claim: m.claim, evidenceIndex: m.evidenceIndex ?? null, basis: m.basis || null })),
  });
  const save = useAction(async (to: 'draft' | 'ready' | 'keep') => {
    const full = { ...body(), date: f.date || null, visibility: f.visibility, category: f.category ?? null, employerId: f.employerId ?? null, projectId: f.projectId ?? null, line: f.line || null };
    const a = await api<any>(isNew ? '/evidence/achievements' : `/evidence/achievements/${f._id}`, { method: isNew ? 'POST' : 'PATCH', body: full });
    // The text is safe now, whatever the next step answers.
    if (isNew) { saved.current = true; sessionStorage.removeItem(KEY); }
    if (to === 'ready' ? a.status !== 'ready' : to === 'draft' && a.status === 'ready') await api(`/evidence/achievements/${a._id}/ready`, { body: { ready: to === 'ready' } });
    return to;
  }, { success: (to) => (to === 'ready' ? 'Saved in your vault' : to === 'draft' ? 'Draft saved' : 'Changes saved'), invalidate: VAULT_KEYS, onSuccess: () => router.push('/evidence') });
  const remove = useAction(() => api(`/evidence/achievements/${f._id}`, { method: 'DELETE' }), { success: 'Deleted', invalidate: VAULT_KEYS, onSuccess: () => router.push('/evidence') });
  const place = projects.data?.find((r) => r._id === f.projectId) ?? roles.data?.find((r) => r._id === f.employerId);
  const addLine = useAction(() => api<{ added: boolean; to: string }>(`/evidence/achievements/${f._id}/line`, { method: 'POST' }), { success: (r) => (r.added ? `The line now stands under ${r.to}` : `It already stands under ${r.to}`), invalidate: [...PROFILE_KEYS, ...VAULT_KEYS] });

  const open = openFigures(f, found(f));
  const refs = f.evidenceRefs.map((r) => ({ ...r, found: r.found !== false }));
  const { issues } = checkAchievement(f as any, refs as any);
  // The open figures have their own box, so the list below names only what else is missing.
  const missing = issues.filter((i) => i.level === 'error' && ['missing_action', 'missing_result'].includes(i.code)).map((i) => i.message);
  const numbers = [...f.metrics, ...open.filter((c) => !f.metrics.some((m) => m.claim === c)).map((claim): Metric => ({ claim }))];
  const unproven = numbers.filter((m) => !(m.evidenceIndex != null && refs[m.evidenceIndex]?.found) && !m.basis?.trim());
  const text = [f.result, note].filter(Boolean).join(' ');
  const vague = !numbers.length && !claimsIn(text).length && !fine ? BETTER.exec(text)?.[0] : undefined;
  const setMetric = (claim: string, v: Partial<Metric>) => setF((x) => ({ ...x, metrics: x.metrics.some((m) => m.claim === claim) ? x.metrics.map((m) => (m.claim === claim ? { ...m, ...v } : m)) : [...x.metrics, { claim, ...v }] }));
  const plain = (claim: string) => { const r = keepQualitative(f, claim); setF(r.form); if (r.left) toast(`“${claim}” is part of the sentence. Please change that sentence yourself.`); };
  const blocked = missing.length > 0 || unproven.length > 0;
  const tooShort = f.title.trim().length < 3;
  const addSkill = () => { const s = skill.split(',').map((x) => x.trim()).filter(Boolean); if (s.length) set({ skills: [...new Set([...f.skills, ...s])] }); setSkill(''); };
  const toProof = () => proof.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });

  return (
    <>
      <PageHeader back={{ href: '/evidence', label: 'Evidence vault' }} title={isNew ? 'Record an achievement' : 'Edit achievement'} subtitle="Write it rough. CareerOS sorts your own words into situation, task, action and result, and asks for proof before a number counts." />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <Card className="min-w-0">
          <div className="space-y-4">
            {isNew && (
              <div>
                <Field label="Your raw note"><Textarea className="min-h-18" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reports took two days. I was asked to speed them up. I built a shared template. They now go out the same day." /></Field>
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <Button size="sm" disabled={note.trim().length < 15} loading={shape.isPending} onClick={() => (!BOXES.some((k) => f[k]?.trim()) || confirm('Replace what stands in the boxes below?')) && shape.mutate({ note })}><Sparkles className="size-3.5" /> Sort into the boxes</Button>
                  <span className="text-xs text-muted">Nothing is saved until you save it.</span>
                </div>
              </div>
            )}
            {notice && <Notice tone="amber">{notice}</Notice>}
            {questions.length > 0 && <Notice><div className="mb-1 font-semibold">Still to answer</div><ul className="list-disc space-y-0.5 pl-5">{questions.map((q) => <li key={q}>{q}</li>)}</ul></Notice>}
            <Field label="Title"><Input value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="Made the monthly report ready the same day" maxLength={200} /></Field>
            <div className="grid gap-3.5 sm:grid-cols-2">
              {BOXES.map((k) => <Field key={k} label={k[0].toUpperCase() + k.slice(1)}><Textarea rows={3} value={f[k] ?? ''} placeholder={ASKS[k]} onChange={(e) => set({ [k]: e.target.value })} /></Field>)}
            </div>

            {numbers.length > 0 ? (
              <section aria-label="Numbers" className={unproven.length ? 'rounded-btn border border-warn-line bg-warn-soft p-4' : 'rounded-btn border border-line p-4'}>
                <h2 className={`font-sans text-sm font-semibold tracking-normal ${unproven.length ? 'text-warn' : ''}`}>{unproven.length ? 'No numbers until there is proof' : 'Numbers and their proof'}</h2>
                <p className="mt-1 text-[13px] text-soft">Link what shows the number, or say how you know it. Without that it stays out of every document. You can also leave it out of the text.</p>
                <ul className="mt-3 space-y-3">
                  {numbers.map((m) => (
                    <li key={m.claim} className="grid items-center gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1.4fr)_auto]">
                      <span className="text-sm font-semibold">“{m.claim}”</span>
                      <Select aria-label={`Proof for ${m.claim}`} value={m.evidenceIndex ?? ''} onChange={(e) => setMetric(m.claim, { evidenceIndex: e.target.value === '' ? null : Number(e.target.value) })}>
                        <option value="">{f.evidenceRefs.length ? 'No linked proof' : 'No proof attached yet'}</option>
                        {f.evidenceRefs.map((r, k) => <option key={k} value={k}>{k + 1}. {r.label ?? r.url ?? r.kind}</option>)}
                      </Select>
                      <Input aria-label={`How you know ${m.claim}`} placeholder="or how you know it" value={m.basis ?? ''} onChange={(e) => setMetric(m.claim, { basis: e.target.value })} />
                      <Button size="sm" onClick={() => plain(m.claim)}>Leave it out</Button>
                    </li>
                  ))}
                </ul>
                {!f.evidenceRefs.length && <Button size="sm" className="mt-3" onClick={toProof}>Attach proof</Button>}
              </section>
            ) : vague && (
              <section aria-label="Numbers" className="rounded-btn border border-warn-line bg-warn-soft p-4">
                <h2 className="font-sans text-sm font-semibold tracking-normal text-warn">No numbers until there is proof</h2>
                <p className="mt-1 text-[13px]">You wrote “{vague}” but give no measurement. Attach a log, report, ticket or message that shows before and after, or keep the result in words.</p>
                <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" onClick={toProof}>Attach proof</Button><Button size="sm" onClick={() => setFine(true)}>Keep it in words</Button></div>
              </section>
            )}

            <div>
              <Field label="Resume line (draft)"><Textarea rows={2} className="min-h-18" value={f.line ?? ''} onChange={(e) => set({ line: e.target.value })} placeholder="One line for a resume, made from the boxes above" maxLength={600} /></Field>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" disabled={!f.action?.trim() && !f.result?.trim()} loading={lines.isPending && lines.variables === 'standard'} onClick={() => lines.mutate('standard')}>{f.line ? 'Write it again' : 'Write it from the boxes'}</Button>
                {LINES.map(([k, l]) => <Button key={k} size="sm" disabled={!f.action?.trim() && !f.result?.trim()} loading={lines.isPending && lines.variables === k} onClick={() => lines.mutate(k)}>{l}</Button>)}
              </div>
              {!isNew && f.line && f.status === 'ready' && f.visibility !== 'private' && place && (
                <p className="mt-3 text-[13px] text-soft">Resumes take their lines from your profile. <button type="button" className="font-semibold text-brand-2 hover:underline" disabled={addLine.isPending} onClick={() => addLine.mutate(undefined)}>Put the saved line under “{place.title}”</button></p>
              )}
            </div>
          </div>
        </Card>

        <div className="space-y-4">
          <Card title="Link it">
            <div className="space-y-3.5">
              <Field label="Role"><Select value={f.employerId ?? ''} onChange={(e) => set({ employerId: e.target.value || null })}><option value="">Not linked</option>{(roles.data ?? []).map((r) => <option key={r._id} value={r._id}>{[r.title, r.organization].filter(Boolean).join(', ')}</option>)}</Select></Field>
              <Field label="Project"><Select value={f.projectId ?? ''} onChange={(e) => set({ projectId: e.target.value || null })}><option value="">Not linked</option>{(projects.data ?? []).map((r) => <option key={r._id} value={r._id}>{r.title}</option>)}</Select></Field>
              <div role="group" aria-label="Skills shown">
                <span className="mb-1.5 block text-xs font-semibold text-muted">Skills shown</span>
                {f.skills.length > 0 && <div className="mb-2 flex flex-wrap gap-1.5">{f.skills.map((s) => <span key={s} className="inline-flex min-h-6 items-center gap-1 rounded-full bg-brand-soft px-2.5 text-xs font-medium text-ok">{s}<button type="button" aria-label={`Remove ${s}`} onClick={() => set({ skills: f.skills.filter((x) => x !== s) })}><X className="size-3" /></button></span>)}</div>}
                <div className="flex gap-2"><Input aria-label="Add a skill" value={skill} placeholder="Add a skill" onChange={(e) => setSkill(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSkill(); } }} onBlur={addSkill} /><Button disabled={!skill.trim()} onClick={addSkill}>Add</Button></div>
              </div>
              <Field label="Category"><Select value={f.category ?? ''} onChange={(e) => set({ category: (e.target.value || null) as AchievementCategory | null })}><option value="">Not sorted</option>{Object.entries(ACHIEVEMENT_CATEGORIES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
              <Field label="Date" hint="YYYY-MM"><Input value={f.date ?? ''} placeholder="2026-06" onChange={(e) => set({ date: e.target.value })} /></Field>
              <Field label="Who can see this">
                <Select value={f.visibility} onChange={(e) => set({ visibility: e.target.value as AchievementForm['visibility'] })}>
                  <option value="private">Private: only me</option>
                  <option value="shareable">Shareable: may be used in my applications</option>
                  <option value="public">Public: may also stand in my portfolio</option>
                </Select>
              </Field>
              <p className="text-xs text-muted">Keep details your employer treats as confidential private. Shareable and public records may go to an AI provider you have allowed to see personal data.</p>
            </div>
          </Card>
          <div ref={proof}>
            <Card title="Evidence">
              {!f.evidenceRefs.length && <p className="mb-3 text-[13px] text-soft">Nothing attached yet. The achievement is marked “Needs evidence”.</p>}
              <EvidenceLinks refs={f.evidenceRefs} exclude={f._id} onAdd={(r) => setF((x) => ({ ...x, evidenceRefs: [...x.evidenceRefs, r] }))} onRemove={(i) => setF((x) => { const d = dropRef(x.evidenceRefs, x.metrics, i); return { ...x, evidenceRefs: d.refs, metrics: d.metrics }; })} />
            </Card>
          </div>
          {blocked && written && (
            <div className="text-[13px] text-soft">
              <p className="font-semibold text-text">Before it can go into the vault</p>
              <ul className="mt-1 list-disc pl-5">{missing.map((m) => <li key={m}>{m}</li>)}{unproven.length > 0 && <li>Give {unproven.map((m) => `“${m.claim}”`).join(', ')} a proof, or leave {unproven.length === 1 ? 'it' : 'them'} out.</li>}</ul>
            </div>
          )}
          <div className="flex flex-wrap gap-2.5">
            {f.status === 'ready' ? (
              <>
                <Button disabled={tooShort} loading={save.isPending && save.variables === 'draft'} onClick={() => save.mutate('draft')}>Back to draft</Button>
                <Button variant="primary" className="flex-1" disabled={tooShort || blocked} loading={save.isPending && save.variables === 'keep'} onClick={() => save.mutate('keep')}>Save changes</Button>
              </>
            ) : (
              <>
                <Button disabled={tooShort || save.isPending} loading={save.isPending && save.variables === 'draft'} onClick={() => save.mutate('draft')}>Save draft</Button>
                <Button variant="primary" className="flex-1" disabled={tooShort || blocked || save.isPending} loading={save.isPending && save.variables === 'ready'} onClick={() => save.mutate('ready')}>Save to vault</Button>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            {tooShort ? <span>It needs a title before it can be saved.</span> : <span />}
            {!isNew && <Button size="sm" variant="ghost" onClick={() => confirm('Delete this achievement?') && remove.mutate(undefined)}><Trash2 className="size-3.5" /> Delete</Button>}
            {isNew && written && <Button size="sm" variant="ghost" onClick={() => { if (confirm('Clear everything on this page?')) { setF({ ...BLANK }); setNote(''); setQuestions([]); setNotice(null); } }}>Start over</Button>}
          </div>
          {!isNew && <p className="text-xs text-muted">Saved text is used from the next document on. Documents you have already made keep their text. <Link href="/evidence" className="text-brand-2 hover:underline">Back without saving</Link></p>}
        </div>
      </div>
    </>
  );
}
