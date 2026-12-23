'use client';

import { Check, CircleAlert, CircleDashed, Copy, ExternalLink, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { ApprovalDialog } from '@/components/approval';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Notice, Select, Textarea } from '@/components/ui';
import { ReplaceResume, useRecommended } from '@/components/resume/connections';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/constants';
import { useDraft } from '@/lib/draft';
import { useAction, useApi } from '@/lib/hooks';

const OPEN_TONE: Record<string, 'green' | 'amber' | 'red' | 'default'> = { open: 'green', reachable: 'amber', unknown: 'amber', closed: 'red' };
const OPEN_LABEL: Record<string, string> = { open: 'Open (confirmed by the ATS)', reachable: 'Page loads (not proof it is open)', unknown: 'Could not confirm', closed: 'Closed' };
const REC_TONE: Record<string, 'green' | 'amber' | 'red' | 'default'> = { excellent: 'green', strong: 'green', possible: 'amber', low: 'default', not_recommended: 'red' };
const METHOD_LABEL: Record<string, string> = { A: 'A · Official API', B: 'B · Verified MCP tool', C: 'C · Assisted (you submit)', D: 'D · Manual (link + prepared content)' };

function copy(text: string) {
  navigator.clipboard.writeText(text).then(() => toast.success('Copied'));
}

function Step({ n, title, done, warn, children }: { n: number; title: string; done?: boolean; warn?: boolean; children: ReactNode }) {
  return (
    <section id={`step-${n}`} className="scroll-mt-20">
      <Card title={<span className="flex items-center gap-2"><span className={`grid size-6 place-items-center rounded-full text-xs ${done ? 'bg-ok/20 text-ok' : warn ? 'bg-warn/20 text-warn' : 'bg-panel-2 text-muted'}`}>{done ? <Check className="size-3.5" /> : n}</span>{title}</span>}>
        {children}
      </Card>
    </section>
  );
}

function List({ items, empty }: { items: string[]; empty: string }) {
  return items?.length ? <ul className="list-disc space-y-0.5 pl-5 text-sm">{items.map((x, i) => <li key={i}>{x}</li>)}</ul> : <p className="text-sm text-muted">{empty}</p>;
}

/** Applying on the employer's own page: check, prepare, validate, then submit there yourself and record it. */
export function ApplySteps({ id }: { id: string }) {
  const key = ['apply-session', id];
  const q = useApi<any>(key, `/apply/sessions/${id}`);
  const s = q.data;
  const inv = { invalidate: [key, ['apply-sessions'], ['apply', id], ['app-board'], ['apps']] };
  const refresh = useAction(() => api(`/apply/sessions/${id}/refresh`, { method: 'POST' }), inv);
  const resume = useAction((b: any) => api(`/apply/sessions/${id}/resume`, { body: b }), { ...inv, success: 'Resume set for this application' });
  const best = useRecommended(s?.jobId ?? null).data?.best;
  const [swap, setSwap] = useState<{ mode: 'use' | 'tailor'; resumeVersionId?: string } | null>(null);
  const choose = (b: { mode: 'use' | 'tailor'; resumeVersionId?: string }) => (s?.resume ? setSwap(b) : resume.mutate(b));
  const approveResume = useAction((rid: string) => api(`/resumes/versions/${rid}/approve`, { method: 'POST' }), { ...inv, success: 'Resume approved' });
  const docs = useAction((b: any) => api(`/apply/sessions/${id}/documents`, { body: b }), inv);
  const approveDoc = useAction((did: string) => api(`/application-documents/${did}/approve`, { method: 'POST' }), { ...inv, success: 'Approved' });
  const saveAnswers = useAction((answers: Record<string, string>) => api(`/apply/sessions/${id}/answers`, { method: 'PUT', body: { answers } }), { ...inv, success: 'Answers saved' });
  const message = useAction((channel: string) => api(`/apply/sessions/${id}/message`, { body: { channel } }), inv);
  const validate = useAction(() => api(`/apply/sessions/${id}/validate`, { method: 'POST' }), inv);
  const ackDup = useAction(() => api(`/apply/sessions/${id}/acknowledge-duplicate`, { method: 'POST' }), inv);
  const [prep, setPrep] = useState<any>(null);
  const prepare = useAction(() => api<any>(`/apply/sessions/${id}/prepare`, { method: 'POST' }), { ...inv, onSuccess: setPrep });
  const [approving, setApproving] = useState(false);
  const sendEmail = useAction(
    async (token: string) => {
      const p = prep.approval.emailPreview;
      await api('/email/send', { body: { to: p.to, subject: p.subject, body: p.body, attachmentIds: p.attachments, approvalId: prep.approval.id, approvalToken: token } });
      return api(`/apply/sessions/${id}/confirm`, { body: { via: 'gmail' } });
    },
    { ...inv, success: 'Sent through Gmail and recorded as applied' },
  );
  const [confirmed, setConfirmed] = useState(false);
  const [reference, setReference] = useState('');
  const confirm = useAction(() => api(`/apply/sessions/${id}/confirm`, { body: { via: 'user', confirmSubmittedByUser: confirmed, reference: reference || null } }), { ...inv, success: 'Recorded as applied' });
  const [typed, setAnswers] = useDraft<any, Record<string, string>>(s?.answers, (d) => Object.fromEntries(Object.entries(d).map(([k, v]: any) => [k, v?.value ?? ''])), id);
  const answers = typed ?? {};
  const [channel, setChannel] = useState('email');

  if (q.isLoading) return <Loading rows={8} />;
  if (q.error) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  const job = s.job ?? {};
  const rec = s.recommendation ?? {};
  const submitted = s.status === 'submitted';
  const issues: any[] = s.validation?.issues ?? [];
  const errors = issues.filter((i) => i.level === 'error');
  const questions: any[] = s.questions ?? [];
  const dirty = questions.some((x) => (answers[x.name] ?? '') !== (s.answers?.[x.name]?.value ?? ''));

  return (
    <>
      {submitted && <Notice>Recorded as applied on {fmtDateTime(s.record?.confirmedAt)} ({s.record?.confirmedBy === 'gmail_api' ? 'Gmail confirmed the email was sent' : 'you confirmed you submitted it'}){s.record?.reference ? `, reference ${s.record.reference}` : ''}. A follow-up is scheduled in Applications.</Notice>}
      <div className="mt-4 grid gap-4 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav className="hidden lg:block">
          <ol className="sticky top-20 space-y-1 text-sm">
            {['Job still open?', 'Evidence', 'Recommendation', 'Resume', 'Documents & questions', 'Message', 'Validation', 'Method', 'Confirmation', 'Record'].map((t, i) => (
              <li key={t}><a href={`#step-${i + 1}`} className="flex gap-2 rounded px-2 py-1 text-muted hover:bg-panel-2 hover:text-text"><span className="w-4 text-right">{i + 1}</span>{t}</a></li>
            ))}
          </ol>
        </nav>
        <div className="space-y-4">
          <Step n={1} title="Is the job still open?" done={s.refresh?.state === 'open'} warn={s.refresh?.state !== 'open'}>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Badge tone={OPEN_TONE[s.refresh?.state] ?? 'default'}>{OPEN_LABEL[s.refresh?.state] ?? 'Not checked'}</Badge>
              <span className="text-muted">{s.refresh?.detail}</span>
              {s.refresh?.checkedAt && <span className="text-xs text-muted">checked {fmtDateTime(s.refresh.checkedAt)}</span>}
              <Button size="sm" onClick={() => refresh.mutate(undefined)} loading={refresh.isPending}>Check again</Button>
            </div>
          </Step>

          <Step n={2} title="Your profile vs. this job" done>
            <div className="grid gap-4 md:grid-cols-2">
              <div><div className="mb-1 text-xs uppercase text-muted">Matched skills</div><div className="flex flex-wrap gap-1">{(rec.highlight?.skills ?? []).map((x: string) => <Badge key={x} tone="green">{x}</Badge>)}{!rec.highlight?.skills?.length && <span className="text-sm text-muted">None</span>}</div></div>
              <div><div className="mb-1 text-xs uppercase text-muted">Missing skills</div><div className="flex flex-wrap gap-1">{(rec.missingSkills ?? []).map((x: string) => <Badge key={x} tone="red">{x}</Badge>)}{!rec.missingSkills?.length && <span className="text-sm text-muted">None</span>}</div></div>
              {rec.unverifiedSkills?.length > 0 && <div><div className="mb-1 text-xs uppercase text-muted">In your profile but not verified</div><div className="flex flex-wrap gap-1">{rec.unverifiedSkills.map((x: string) => <Badge key={x} tone="amber">{x}</Badge>)}</div></div>}
              <div className="text-sm"><div className="mb-1 text-xs uppercase text-muted">Relevant work</div><List items={[...(rec.highlight?.projects ?? []).map((p: string) => `Project: ${p}`), ...(rec.highlight?.experience ?? []).map((e: string) => `Experience: ${e}`)]} empty="No closely related projects found." /></div>
              {rec.experienceGap && <div className="text-sm text-warn">{rec.experienceGap}</div>}
              {rec.location && <div className="text-sm text-muted">Location: {rec.location}</div>}
            </div>
          </Step>

          <Step n={3} title="Recommendation" done>
            <div className="mb-2 flex items-center gap-2"><Badge tone={REC_TONE[rec.band] ?? 'default'}>{rec.label}</Badge><span className="text-sm text-muted">match score {rec.score} (from fixed bands; not a hiring probability)</span></div>
            <div className="grid gap-4 md:grid-cols-2">
              <div><div className="mb-1 text-xs uppercase text-muted">Reasons to apply</div><List items={rec.reasons ?? []} empty="—" /></div>
              <div><div className="mb-1 text-xs uppercase text-muted">Risks</div><List items={rec.risks ?? []} empty="None found" /></div>
            </div>
          </Step>

          <Step n={4} title="Resume" done={s.resume?.status === 'approved'} warn={!!s.resume && s.resume.status !== 'approved'}>
            <div className="space-y-3 text-sm">
              {s.resume ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{s.resume.name}</span>
                  <Badge tone={s.resume.status === 'approved' ? 'green' : 'amber'}>{s.resume.status}</Badge>
                  <a className="inline-flex items-center gap-1 text-brand-2" href={`/api/v1/resumes/versions/${s.resume._id}/preview`} target="_blank" rel="noreferrer">Preview <ExternalLink className="size-3" /></a>
                  {s.resume.tailored && <Link className="text-brand-2" href={`/resume-studio/${s.resume._id}/tailor`}>Suggested changes</Link>}
                  {s.resume.status !== 'approved' && <Button size="sm" variant="primary" onClick={() => approveResume.mutate(s.resume._id)} loading={approveResume.isPending}>I reviewed it: approve</Button>}
                </div>
              ) : <p className="text-muted">No resume chosen yet.</p>}
              {s.resumeDiff && (
                <div className="rounded-lg border border-line bg-panel-2 p-3 text-xs">
                  <div className="mb-1 text-muted">Changes from “{s.resumeDiff.base}”</div>
                  {s.resumeDiff.skillsAdded.length > 0 && <div>Skills added: {s.resumeDiff.skillsAdded.join(', ')}</div>}
                  {s.resumeDiff.skillsRemoved.length > 0 && <div>Skills removed: {s.resumeDiff.skillsRemoved.join(', ')}</div>}
                  <div>Summary {s.resumeDiff.summaryChanged ? 'rewritten' : 'unchanged'} · headline {s.resumeDiff.headlineChanged ? 'changed' : 'unchanged'} · skill and bullet order put this job’s skills first</div>
                </div>
              )}
              {(s.resume?.groundingIssues ?? []).filter((g: any) => g.kind !== 'info').map((g: any, i: number) => <Notice key={i} tone="amber">{g.message}</Notice>)}
              {best && String(best.id) !== String(s.resume?._id) && <Notice>“{best.name}” fits this job best: {best.reasons.join(', ').toLowerCase()}. <button type="button" className="font-semibold underline" onClick={() => choose({ mode: 'use', resumeVersionId: best.id })}>Use it</button></Notice>}
              <div className="flex flex-wrap items-end gap-2">
                <Field label="Use an existing version">
                  <Select aria-label="Resume version" defaultValue="" onChange={(e) => { if (e.target.value && e.target.value !== s.resume?._id) choose({ mode: 'use', resumeVersionId: e.target.value }); e.target.value = ''; }}>
                    <option value="">Choose…</option>
                    {(s.resumeVersions ?? []).map((v: any) => <option key={v._id} value={v._id}>{v.name} ({v.status}{v.isDefault ? ', default' : ''})</option>)}
                  </Select>
                </Field>
                <Button onClick={() => choose({ mode: 'tailor' })} loading={resume.isPending}>Tailor a version for this job</Button>
              </div>
              {swap && s.resume && <ReplaceResume name={s.resume.name} busy={resume.isPending} onClose={() => setSwap(null)} onYes={() => resume.mutate({ ...swap, confirmReplace: true }, { onSettled: () => setSwap(null) })} />}
              <p className="text-xs text-muted">Tailoring makes a new resume and changes the order for this job. Better wording is only suggested, and you decide about each point.</p>
            </div>
          </Step>

          <Step n={5} title="Documents and the form’s questions" done={questions.length > 0 && !questions.some((x) => x.required && x.kind !== 'sensitive' && x.type !== 'file' && !s.answers?.[x.name]?.value)}>
            <div className="space-y-4 text-sm">
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => docs.mutate({ questions: true })} loading={docs.isPending}>{questions.length ? 'Re-read questions' : 'Read the application questions'}</Button>
                <Button onClick={() => docs.mutate({ coverLetter: true })} loading={docs.isPending}>{s.coverLetter ? 'New cover letter' : 'Write a cover letter'}</Button>
                <Button onClick={() => docs.mutate({ answers: true })} loading={docs.isPending}>Draft answers to common questions</Button>
              </div>
              {s.coverLetter && (
                <div className="rounded-lg border border-line p-3">
                  <div className="mb-2 flex items-center gap-2"><span className="font-medium">Cover letter</span><Badge tone={s.coverLetter.status === 'approved' ? 'green' : 'amber'}>{s.coverLetter.status}</Badge><span className="text-xs text-muted">{s.coverLetter.generatedBy}</span>
                    <Button size="sm" variant="ghost" onClick={() => copy(String(s.coverLetter.content))}><Copy className="size-3.5" /> Copy</Button>
                    <Link className="text-[13px] font-semibold text-brand-2 hover:underline" href={`/resume-studio?doc=${s.coverLetter._id}`}>Edit, tone and files</Link>
                    {s.coverLetter.status !== 'approved' && <Button size="sm" variant="primary" onClick={() => approveDoc.mutate(s.coverLetter._id)}>I reviewed it: approve</Button>}
                  </div>
                  <pre className="max-h-64 overflow-auto whitespace-pre-wrap font-sans text-sm">{String(s.coverLetter.content)}</pre>
                  {s.coverLetter.notice && <Notice tone="amber">{s.coverLetter.notice}</Notice>}
                  {(s.coverLetter.groundingIssues ?? []).filter((g: any) => g.kind !== 'info').map((g: any, i: number) => <Notice key={i} tone="amber">{g.message}</Notice>)}
                </div>
              )}
              {s.answersDoc && (
                <div className="rounded-lg border border-line p-3">
                  <div className="mb-2 flex items-center gap-2"><span className="font-medium">Drafted answers</span><Badge tone={s.answersDoc.status === 'approved' ? 'green' : 'amber'}>{s.answersDoc.status}</Badge>{s.answersDoc.status !== 'approved' && <Button size="sm" variant="primary" onClick={() => approveDoc.mutate(s.answersDoc._id)}>I reviewed them: approve</Button>}</div>
                  <dl className="space-y-1">{Object.entries(s.answersDoc.content ?? {}).map(([k, v]) => <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="whitespace-pre-wrap">{String(v)}</dd></div>)}</dl>
                </div>
              )}
              {questions.length > 0 && (
                <div>
                  <div className="mb-2 text-xs text-muted">Questions from: {s.questionsSource}. Answers come only from your profile or from you. Sensitive questions are never answered for you.</div>
                  <div className="space-y-2">
                    {questions.map((x) => {
                      const a = s.answers?.[x.name];
                      return (
                        <div key={x.name} className="grid items-start gap-2 md:grid-cols-[260px_1fr]">
                          <label htmlFor={`q-${x.name}`} className="pt-1.5 text-sm">{x.label}{x.required && <span className="text-accent"> *</span>} {x.kind === 'sensitive' && <Badge tone="red">sensitive</Badge>}</label>
                          <div>
                            {x.type === 'file' ? <p className="pt-1.5 text-xs text-muted">Attach it yourself on the form.</p> : x.options?.length ? (
                              <Select id={`q-${x.name}`} value={answers[x.name] ?? ''} onChange={(e) => setAnswers({ ...answers, [x.name]: e.target.value })}>
                                <option value="">—</option>
                                {x.options.map((o: any) => <option key={o.value} value={o.label}>{o.label}</option>)}
                              </Select>
                            ) : x.type === 'textarea' ? <Textarea id={`q-${x.name}`} rows={3} value={answers[x.name] ?? ''} onChange={(e) => setAnswers({ ...answers, [x.name]: e.target.value })} /> : <Input id={`q-${x.name}`} value={answers[x.name] ?? ''} onChange={(e) => setAnswers({ ...answers, [x.name]: e.target.value })} />}
                            {x.type !== 'file' && <div className="mt-0.5 text-[11px] text-muted">{a?.source ? `from ${a.source}` : a?.needsUser}</div>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <Button className="mt-2" variant="primary" disabled={!dirty} onClick={() => saveAnswers.mutate(Object.fromEntries(questions.filter((x) => x.type !== 'file').map((x) => [x.name, answers[x.name] ?? ''])))} loading={saveAnswers.isPending}>Save answers</Button>
                </div>
              )}
            </div>
          </Step>

          <Step n={6} title="Message for this source (optional)" done={!!s.outreach}>
            <div className="space-y-2 text-sm">
              <div className="flex flex-wrap items-end gap-2">
                <Field label="Channel"><Select value={channel} onChange={(e) => setChannel(e.target.value)}><option value="email">Email</option><option value="linkedin_message">LinkedIn message</option><option value="linkedin_connection">LinkedIn connection note</option><option value="whatsapp">WhatsApp</option><option value="other">Other</option></Select></Field>
                <Button onClick={() => message.mutate(channel)} loading={message.isPending}>Draft message</Button>
              </div>
              {s.outreach && (
                <div className="rounded-lg border border-line p-3">
                  {s.outreach.subject && <div className="mb-1 font-medium">{s.outreach.subject}</div>}
                  <pre className="whitespace-pre-wrap font-sans">{s.outreach.body}</pre>
                  <div className="mt-2 flex gap-2"><Button size="sm" onClick={() => copy(s.outreach.body)}><Copy className="size-3.5" /> Copy</Button><Link className="text-xs text-brand-2" href={`/email?outreachId=${s.outreach._id}`}>Send by email (with approval)</Link></div>
                  <p className="mt-1 text-xs text-muted">LinkedIn messages are sent by you on LinkedIn: copy the text, open the profile, send it yourself.</p>
                </div>
              )}
            </div>
          </Step>

          <Step n={7} title="Validation" done={s.validation?.ok} warn={s.validation && !s.validation.ok}>
            <div className="space-y-2 text-sm">
              <Button onClick={() => validate.mutate(undefined)} loading={validate.isPending}>{s.validation ? 'Check again' : 'Check everything'}</Button>
              {issues.map((i, k) => (
                <div key={k} className="flex items-start gap-2">
                  {i.level === 'error' ? <CircleAlert className="mt-0.5 size-4 shrink-0 text-accent" /> : i.level === 'warning' ? <CircleAlert className="mt-0.5 size-4 shrink-0 text-warn" /> : <CircleDashed className="mt-0.5 size-4 shrink-0 text-muted" />}
                  <span>{i.message}</span>
                  {i.code === 'duplicate' && <Button size="sm" onClick={() => ackDup.mutate(undefined)}>This is a different application</Button>}
                </div>
              ))}
              {s.validation?.ok && <p className="text-ok">No blocking issues{issues.length ? '; read the warnings above' : ''}.</p>}
            </div>
          </Step>

          <Step n={8} title="How to apply" done={!!s.method}>
            {s.method && (
              <div className="space-y-1 text-sm">
                <div className="flex items-center gap-2"><Badge tone="brand">{METHOD_LABEL[s.method.letter]}</Badge><span className="text-muted">{s.method.platformLabel}</span></div>
                <p>{s.method.why}</p>
                {s.method.applyEmail && <p className="text-xs text-muted">Application email {s.method.applyEmail} was found in the posting’s {s.method.applyEmailFrom === 'contact' ? 'contact field' : 'text'}.</p>}
              </div>
            )}
          </Step>

          <Step n={9} title="Confirmation" done={!!prep || submitted}>
            <div className="space-y-3 text-sm">
              {!submitted && <Button variant="primary" disabled={!s.validation?.ok} onClick={() => prepare.mutate(undefined)} loading={prepare.isPending}>Show what will be shared</Button>}
              {!s.validation?.ok && !submitted && <p className="text-xs text-muted">Run validation (step 7) and fix the blocking issues first.</p>}
              {prep && (
                <div className="space-y-3 rounded-lg border border-line p-3">
                  <dl className="grid grid-cols-[140px_1fr] gap-1">
                    <dt className="text-muted">Platform</dt><dd>{prep.summary.platform}</dd>
                    <dt className="text-muted">Company / role</dt><dd>{prep.summary.company ?? '—'} · {prep.summary.role}</dd>
                    <dt className="text-muted">Destination</dt><dd className="break-all">{prep.summary.destination ?? '—'}</dd>
                    <dt className="text-muted">Files</dt><dd>{prep.summary.files.map((f: any) => `${f.kind === 'resume' ? 'Resume' : 'Cover letter'}: ${f.name}`).join(' · ')}</dd>
                  </dl>
                  {prep.summary.answers.length > 0 && <div><div className="mb-1 text-xs uppercase text-muted">Answers shared</div><ul className="space-y-0.5">{prep.summary.answers.map((a: any) => <li key={a.name}><span className="text-muted">{a.label}:</span> {a.value} <Button size="sm" variant="ghost" onClick={() => copy(a.value)}><Copy className="size-3" /></Button></li>)}</ul></div>}
                  {prep.summary.leftForYou.length > 0 && <div><div className="mb-1 text-xs uppercase text-muted">You answer these on the form</div><List items={prep.summary.leftForYou.map((x: any) => `${x.label}${x.why ? ` (${x.why})` : ''}`)} empty="" /></div>}
                  <Notice tone="amber">{prep.notice}</Notice>
                  {prep.approval && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button variant="primary" disabled={!prep.approval.canSend} onClick={() => setApproving(true)} loading={sendEmail.isPending}><ShieldCheck className="size-4" /> Review and approve the email</Button>
                      {!prep.approval.canSend && <span className="text-xs text-muted">Gmail is not connected.</span>}
                    </div>
                  )}
                  {prep.bookmarklet && (
                    <div className="space-y-1">
                      <div className="text-xs uppercase text-muted">Assisted fill (in your own browser)</div>
                      <p>Drag this button to your bookmarks bar. On the company’s application page, click it: it fills the fields above, outlines them and lists what is left. It never submits and only runs on company ATS pages.</p>
                      {/* eslint-disable-next-line jsx-a11y/anchor-is-valid */}
                      <a href={prep.bookmarklet} onClick={(e) => { e.preventDefault(); toast.message('Drag it to your bookmarks bar, then click it on the application page.'); }} className="inline-flex rounded-lg border border-brand/50 bg-brand/15 px-3 py-1.5 text-brand-2">CareerOS fill: {job.company ?? 'application'}</a>
                    </div>
                  )}
                  {prep.summary.method.url && <a className="inline-flex items-center gap-1 text-brand-2" href={prep.summary.method.url} target="_blank" rel="noopener noreferrer nofollow">Open the application page <ExternalLink className="size-3.5" /></a>}
                </div>
              )}
            </div>
          </Step>

          <Step n={10} title="Record" done={submitted}>
            {submitted ? (
              <p className="text-sm">Recorded. <Link className="text-brand-2" href={`/applications/${s.applicationId}`}>Open the application</Link>.</p>
            ) : (
              <div className="space-y-2 text-sm">
                <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> <span>I submitted this application myself on {s.method?.platformLabel ?? 'the employer’s site'}. (Opening the page or clicking Apply does not count.)</span></label>
                <Field label="Reference number (optional)"><Input value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
                <Button variant="primary" disabled={!confirmed} onClick={() => confirm.mutate(undefined)} loading={confirm.isPending}>Record as applied</Button>
              </div>
            )}
          </Step>
        </div>
      </div>
      {approving && prep?.approval && <ApprovalDialog approval={prep.approval} onClose={() => setApproving(false)} onApproved={(token) => { setApproving(false); sendEmail.mutate(token); }} />}
    </>
  );
}
