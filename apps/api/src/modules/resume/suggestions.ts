/**
 * Help with the wording. Rules and, if one is connected, a model propose; the person accepts, changes or refuses each one.
 * A text of a model that says more than the records behind it is never offered. Nothing here changes a resume by itself.
 */
import { BadRequestException, Body, Controller, Get, Injectable, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { resumeWordingPrompt, resumeWordingSchema, type WordingPiece } from '@careeros/ai';
import {
  LINE_ACTIONS, SUMMARY_ACTIONS, achievementLine, applySuggestion, evidenceText, improveByRules, lineQuestions, linesOfEntry, openFigures, placeOfTarget, planResume, resumeYears, shortenByRules, shorterSummary, skillKey, skillRows, summaryFromFacts, withoutClaims, withoutPerson, wordingProblems,
  type FitJob, type ResumePatch, type ResumeDocument, type SuggestTarget, type Suggested, type Wording,
} from '@careeros/shared';
import { z } from 'zod';
import { AgentTask, agentStep } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe } from '../../common/common';
import { oneAtATime } from '../../common/one-at-a-time';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { AiService } from '../ai/ai';
import { ProfileService } from '../profile/profile';
import { ResumeChecks, jobAskSchema } from './checks';
import { ResumeDrafts } from './drafts';
import { ResumeService } from './resume';
import { Spelling } from './spelling';

const KEEP_DECIDED = 200;
const actions = [...new Set([...Object.keys(SUMMARY_ACTIONS), ...Object.keys(LINE_ACTIONS)])] as [string, ...string[]];
const askSchema = jobAskSchema.extend({
  /** `resume` looks at every line, the skills and the order of sections. */
  where: z.enum(['summary', 'line', 'resume']),
  entry: z.string().regex(/^[a-f0-9]{24}$/).optional(),
  line: z.number().int().min(0).max(60).optional(),
  action: z.enum(actions).default('improve'),
}).refine((b) => b.where !== 'line' || (!!b.entry && b.line !== undefined), { message: 'Say which line.', path: ['line'] })
  .refine((b) => (b.where === 'line' ? b.action in LINE_ACTIONS : b.where === 'summary' ? b.action in SUMMARY_ACTIONS : b.action === 'improve'), { message: 'This help does not exist here.', path: ['action'] });
export type SuggestAsk = z.infer<typeof askSchema>;
const decideSchema = z.object({
  state: z.enum(['accepted', 'refused']),
  /** Your own version of it. */
  text: z.string().trim().min(1).max(4000).optional(),
  rev: z.number().int().min(0).optional(),
});
const listQuery = z.object({ state: z.enum(['open', 'accepted', 'refused', 'gone']).optional() });

interface Piece { target: SuggestTarget; what: string; text: string; /** Records of exactly this piece. */ near: string }

@Injectable()
export class ResumeSuggestions {
  constructor(
    private readonly db: DbService,
    private readonly drafts: ResumeDrafts,
    private readonly resumes: ResumeService,
    private readonly checks: ResumeChecks,
    private readonly profile: ProfileService,
    private readonly spelling: Spelling,
    private readonly ai: AiService,
    private readonly audit: AuditService,
  ) {}

  /** What the profile holds, for the rules and for the gate. */
  async records(userId: string) {
    const [block, vault, p]: [Awaited<ReturnType<ProfileService['profileBlock']>>, any[], any] = await Promise.all([this.profile.profileBlock(userId), this.profile.usableAchievements(userId), this.profile.get(userId)]);
    const proof = await Promise.all(vault.map(async (a) => ({ a, open: openFigures(a, (await this.profile.resolveRefs(userId, a.evidenceRefs ?? [])).map((x) => x.found)) })));
    return { all: block.evidenceText, skills: block.allowedSkills, vault: proof, person: p };
  }

  /** Text and records of one line. What the entry says about itself, never what another role shows. */
  piece(r: any, rec: Awaited<ReturnType<ResumeSuggestions['records']>>, document: ResumeDocument, t: SuggestTarget): Piece {
    if (t.kind === 'line') {
      const f = r.facts?.items?.[t.entry];
      if (!f) throw new BadRequestException('This entry is not part of the resume.');
      const lines = linesOfEntry(r.content, r.facts, t.entry);
      const own = rec.vault.filter(({ a }) => String(a.employerId) === t.entry || String(a.projectId) === t.entry).map(({ a }) => [a.title, a.situation, a.task, a.action, a.result, (a.skills ?? []).join(', ')].filter(Boolean).join(' '));
      const near = [f.title, f.organization, f.location, f.description, ...(f.bullets ?? []), r.content.intros?.[t.entry], ...lines, (f.skills ?? []).join(', '), f.details?.problem, f.details?.architecture, f.details?.features, f.details?.role, f.details?.teamSize ? `Team of ${f.details.teamSize}` : '', ...own].filter(Boolean).join('\n');
      return { target: t, what: `a line of the ${f.type === 'project' ? 'project' : 'role'} “${f.title}”`, text: lines[t.line ?? -1] ?? '', near };
    }
    return { target: t, what: 'the summary at the top', text: r.content.summary ?? '', near: `${rec.all}\n${evidenceText(document)}` };
  }

  /** Asks the model, and keeps only what the records back. `null`: no model may see this, or it did not answer. */
  async byModel(userId: string, action: string, pieces: Piece[], rec: Awaited<ReturnType<ResumeSuggestions['records']>>, opts: { job?: FitJob | null; language?: string | null }) {
    if (!pieces.length) return { found: [] as Suggested[], by: 'rules', dropped: [] as string[], notice: null as string | null };
    if (!(await this.ai.canRun(userId, true))) return { found: [], by: 'rules', dropped: [], notice: `These come from fixed rules. ${await this.ai.whyNot(userId)}` };
    const p = rec.person;
    const veil = withoutPerson({ fullName: p.fullName, email: p.email, phone: p.phone, location: p.location, address: p.address, links: Object.values(p.links ?? {}).filter((x): x is string => typeof x === 'string') });
    const sent: WordingPiece[] = pieces.map((x, i) => ({ key: `p${i + 1}`, what: veil.hide(x.what), text: veil.hide(x.text), facts: veil.hide(x.near.slice(0, 5000)) }));
    const q = opts.job?.requirements;
    const job = opts.job && { title: opts.job.title, asks: [`Skills: ${[...(q?.requiredSkills ?? []), ...(q?.preferredSkills ?? [])].join(', ')}`, ...(q?.responsibilities ?? []).slice(0, 12)].join('\n') };
    try {
      const { data, response } = await agentStep('resume', 'wording.model', () => this.ai.structured(userId, { task: 'resume_wording', messages: resumeWordingPrompt(action, sent, { job, language: opts.language }), containsPersonalData: true, temperature: 0.3, deadlineMs: 120_000, maxTokens: Math.min(3000, 500 + pieces.length * 120) }, resumeWordingSchema), 'prepare');
      const by = `llm:${response.providerId}`;
      const found: Suggested[] = [];
      const dropped: string[] = [];
      const count = new Map<string, number>();
      for (const s of veil.show(data).suggestions) {
        const x = pieces[Number(s.key.replace(/^p/, '')) - 1];
        if (!x) continue;
        const text = s.text.replace(/\s+/g, ' ').replace(/^[-•*]\s*/, '').trim();
        if (text.toLowerCase() === x.text.trim().toLowerCase() || (count.get(s.key) ?? 0) >= 2) continue;
        const bad = wordingProblems(text, { near: `${x.text}\n${x.near}`, all: rec.all, skills: rec.skills });
        if (bad.length) { dropped.push(...bad); continue; }
        // The reason is shown to the person, so it may not smuggle a claim in either.
        const reason = wordingProblems(s.reason, { near: `${x.text}\n${x.near}\n${text}\nincreased improved led expert saved`, all: rec.all, skills: rec.skills }).length ? 'Other words for the same.' : s.reason.trim();
        count.set(s.key, (count.get(s.key) ?? 0) + 1);
        found.push({ target: x.target, old: x.text, now: text, reason });
      }
      const said = [...new Set(dropped)];
      return { found, by, dropped: said, notice: said.length ? `Something the model wrote is not offered, because your profile does not show it: ${said.slice(0, 4).join(', ')}.` : null };
    } catch {
      return { found: [], by: 'rules', dropped: [], notice: 'The AI model did not answer, so these come from fixed rules.' };
    }
  }

  private async claims(userId: string, x: Piece): Promise<{ found: Suggested[]; notes: string[] }> {
    const open = await this.resumes.unbacked(userId, x.text);
    if (!open.length) return { found: [], notes: ['Nothing to repair: your profile shows every figure and every claim of expertise in this text.'] };
    const figures = open.filter((c) => c.reason === 'figure').flatMap((c) => c.claim.split(', '));
    const w = withoutClaims(x.text, figures);
    return { found: w ? [{ target: x.target, old: x.text, now: w.text, reason: w.reason }] : [], notes: open.map((c) => (c.reason === 'figure' ? `Nothing in your profile shows “${c.claim}”.` : `The text claims expertise in ${c.claim}, and no work in your profile shows it.`)) };
  }

  async ask(userId: string, id: string, b: SuggestAsk) {
    return oneAtATime(`suggest:${userId}:${id}`, async () => {
      const r = await this.drafts.find(userId, id);
      if (!r.facts) throw new BadRequestException('Open this resume once in the editor first.');
      const [{ document }, rec, job] = await Promise.all([this.drafts.build(userId, r), this.records(userId), this.checks.job(userId, b, r)]);
      const english = (r.content.language ?? 'en').startsWith('en');
      if (b.action === 'tailor' && !job) throw new BadRequestException('Choose a job first.');
      const found: Array<Suggested & { by?: string }> = [];
      const notes: string[] = [];
      let questions: string[] = [];
      let notice: string | null = null;
      const add = (x: Piece, w: Wording | null) => { if (w && w.text.trim() && w.text.trim() !== x.text.trim()) found.push({ target: x.target, old: x.text, now: w.text, reason: w.reason }); };

      if (b.where === 'resume') {
        const plan = planResume({ content: r.content, facts: r.facts, document, skills: rec.skills });
        found.push(...plan.changes.filter((c) => english || !['line', 'summary'].includes(c.target.kind)));
        notes.push(...plan.notes);
        const pieces = [this.piece(r, rec, document, { kind: 'summary' }), ...[...r.content.experienceIds, ...r.content.projectIds].filter((e: string) => r.facts.items[e]).flatMap((e: string) => linesOfEntry(r.content, r.facts, e).map((_, line) => this.piece(r, rec, document, { kind: 'line', entry: e, line })))].filter((x) => x.text.trim()).slice(0, 25);
        const m = await this.byModel(userId, 'improve', pieces, rec, { job, language: r.content.language });
        // The model's wording stands in place of the rule's for the same text.
        const same = (a: SuggestTarget) => JSON.stringify(a);
        const done = new Set(m.found.map((x) => same(x.target)));
        found.splice(0, found.length, ...found.filter((x) => !done.has(same(x.target))), ...m.found.map((x) => ({ ...x, by: m.by })));
        notice = m.notice;
      } else {
        const x = this.piece(r, rec, document, b.where === 'summary' ? { kind: 'summary' } : { kind: 'line', entry: b.entry!, line: b.line! });
        if (b.where === 'line' && !x.text.trim()) throw new BadRequestException('This line is empty. Write what you did first.');
        if (b.action === 'facts') {
          const c = await this.claims(userId, x);
          found.push(...c.found);
          notes.push(...c.notes);
        } else {
          if (x.target.kind === 'line') {
            const f = r.facts.items[b.entry!];
            questions = english ? lineQuestions(x.text, (f.skills ?? []).filter((s: string) => rec.skills.some((y) => skillKey(y) === skillKey(s)))) : [];
            if (english) add(x, b.action === 'shorter' ? shortenByRules(x.text) : improveByRules(x.text));
            if (b.action === 'achievement') {
              // Records with proof that belong to this entry are the best source of an achievement.
              const has = new Set(linesOfEntry(r.content, r.facts, b.entry!).map((l) => l.trim().toLowerCase()));
              for (const { a, open } of rec.vault.filter(({ a: v }) => String(v.employerId) === b.entry || String(v.projectId) === b.entry).slice(0, 3)) {
                const line = achievementLine(a, 'standard', open);
                if (line && !has.has(line.toLowerCase())) found.push({ target: { kind: 'line', entry: b.entry! }, old: '', now: line, reason: `From your achievement “${a.title}”. It is added as a new line.` });
              }
            }
          } else if (b.action === 'shorten') { if (x.text) add(x, shorterSummary(x.text)); }
          else if (['generate', 'technical', 'tailor'].includes(b.action) || !x.text) add(x, await this.summary(userId, r, document, rec, b.action, job));
          else if (english) add(x, improveByRules(x.text));
          const spell = await this.spelling.check([{ text: x.text }], [rec.person.fullName, rec.all].join('\n'), r.content.language);
          const sure = (spell.findings ?? []).filter((s) => s.apply?.kind === 'replace' && s.apply.to.length === 1);
          if (sure.length) {
            const w = sure.reduce((t, s) => (s.apply?.kind === 'replace' ? t.replace(s.apply.from, s.apply.to[0]!) : t), x.text);
            if (w !== x.text && !found.length) add(x, { text: w, reason: 'Spelling and grammar.' });
          }
          const m = await this.byModel(userId, b.action, [x], rec, { job, language: r.content.language });
          found.unshift(...m.found.map((y) => ({ ...y, by: m.by })));
          notice = m.notice;
        }
      }
      const suggestions = await this.keep(userId, r, b.where === 'resume' ? 'resume' : b.action, found, b.where === 'resume' ? {} : { 'target.kind': b.where === 'summary' ? 'summary' : 'line', ...(b.entry ? { 'target.entry': b.entry, 'target.line': { $in: [b.line, null] } } : {}) });
      return { suggestions, questions, notes, notice };
    });
  }

  /** A summary of fixed sentences. */
  async summary(userId: string, r: any, document: ResumeDocument, rec: Awaited<ReturnType<ResumeSuggestions['records']>>, action: string, job: FitJob | null): Promise<Wording | null> {
    const first = document.experience[0];
    const role = first && { title: first.title, organization: first.organization, current: r.facts.items[first.id!]?.current };
    const sure = new Set(rec.skills.map(skillKey));
    const rows = job ? skillRows({ document, job, skills: rec.skills }) : [];
    const best = rec.vault.find(({ a }) => r.content.experienceIds.includes(String(a.employerId)) || r.content.projectIds.includes(String(a.projectId)));
    const text = summaryFromFacts({
      headline: r.content.headline, years: resumeYears(document, r.facts), role, skills: r.content.skills.filter((s: string) => sure.has(skillKey(s))), matched: action === 'tailor' ? rows.filter((x) => x.place === 'shown' || x.place === 'have').map((x) => x.skill) : [],
      achievement: best && action !== 'technical' ? achievementLine(best.a, 'shorter', best.open) : null, target: job?.title ?? r.content.targetTitle, objective: r.content.objective,
    }, action === 'technical');
    return text ? { text, reason: action === 'tailor' ? 'Made of your facts. What the job asks for and you have stands first.' : action === 'technical' ? 'Made of your facts, with your tools and methods.' : 'Made of your facts: title, years, role, skills and an achievement with proof.' } : null;
  }

  /** Stores what is offered. What was refused for the same text does not come back. */
  async keep(userId: string, r: any, action: string, found: Array<Suggested & { by?: string }>, replaces: Record<string, unknown> | null, extra: Record<string, unknown> = {}) {
    const no: any[] = await this.db.resumeSuggestions.find({ userId, resumeId: r._id, state: 'refused' }).select('target old now').lean();
    const key = (s: { target: any; old: unknown; now: unknown }) => { const { line: _l, ...t } = s.target; return JSON.stringify([t, s.old, s.now]); };
    const refused = new Set(no.map(key));
    const seen = new Set<string>();
    const fresh = found.filter((s) => !refused.has(key(s)) && !seen.has(key(s)) && seen.add(key(s)));
    if (replaces) await this.db.resumeSuggestions.deleteMany({ userId, resumeId: r._id, state: 'open', action: { $ne: 'tailoring' }, ...replaces });
    const docs: any[] = fresh.length ? await this.db.resumeSuggestions.insertMany(fresh.map((s) => ({ ...extra, userId, resumeId: r._id, action, target: s.target, old: s.old, now: s.now, reason: s.reason, by: s.by ?? 'rules', at: new Date() }))) : [];
    return docs.map((d) => this.show(d.toObject ? d.toObject() : d, r));
  }
  show(s: any, r: any) {
    const title = s.target.entry ? (r.facts?.items?.[s.target.entry]?.title ?? null) : null;
    return { id: String(s._id), resumeId: String(s.resumeId), action: s.action, target: s.target, place: placeOfTarget(s.target, r.facts), entryTitle: title, old: s.old ?? '', now: s.now ?? '', reason: s.reason, by: s.by, state: s.state, edited: !!s.edited, taken: s.taken ?? null, at: s.at, decidedAt: s.decidedAt ?? null };
  }

  async list(userId: string, id: string, state?: string, extra: Record<string, unknown> = {}) {
    const r = await this.drafts.find(userId, id);
    const xs: any[] = await this.db.resumeSuggestions.find({ userId, resumeId: r._id, ...(state ? { state } : {}), ...extra }).sort({ at: -1, _id: 1 }).limit(200).lean();
    return { suggestions: xs.map((s) => this.show(s, r)) };
  }

  /** The person's decision about one suggestion. */
  async decide(userId: string, id: string, b: z.infer<typeof decideSchema>) {
    const s: any = await this.db.resumeSuggestions.findOne({ _id: id, userId }).lean();
    if (!s) throw new NotFoundException('Suggestion not found');
    if (s.state !== 'open') throw new BadRequestException('You have already decided about this one.');
    let resume: any = null;
    const set: Record<string, unknown> = { state: b.state, decidedAt: new Date() };
    if (b.state === 'accepted') {
      if (b.text && typeof s.now !== 'string') throw new BadRequestException('Only a text can be changed here.');
      const r = await this.drafts.find(userId, String(s.resumeId));
      const change = applySuggestion(r.content, r.facts ?? { items: {} }, s.target, s.old ?? '', b.text ?? s.now);
      if (!change) {
        await this.db.resumeSuggestions.updateOne({ _id: id, userId, state: 'open' }, { $set: { state: 'gone', decidedAt: new Date() } });
        throw new BadRequestException({ message: 'The text was changed since, so this suggestion no longer fits. Ask again.', code: 'GONE' });
      }
      resume = await this.drafts.patch(userId, String(r._id), { ...change, rev: b.rev ?? r.rev ?? 0, note: 'suggestion accepted' } as ResumePatch);
      const text = b.text ?? s.now;
      set.taken = text;
      if (b.text && b.text !== s.now) set.edited = true;
    }
    const done: any = await this.db.resumeSuggestions.findOneAndUpdate({ _id: id, userId, state: 'open' }, { $set: set }, { new: true }).lean();
    // Another suggestion for the same text no longer has its text.
    if (resume && ['summary', 'line', 'intro', 'headline'].includes(s.target.kind) && s.old) await this.db.resumeSuggestions.updateMany({ userId, resumeId: s.resumeId, state: 'open', 'target.kind': s.target.kind, ...(s.target.entry ? { 'target.entry': s.target.entry } : {}), old: s.old }, { $set: { state: 'gone', decidedAt: new Date() } });
    const old: any[] = await this.db.resumeSuggestions.find({ userId, resumeId: s.resumeId, state: { $ne: 'open' }, action: { $ne: 'tailoring' } }).sort({ decidedAt: -1 }).skip(KEEP_DECIDED).select('_id').lean();
    if (old.length) await this.db.resumeSuggestions.deleteMany({ userId, _id: { $in: old.map((o) => o._id) } });
    await this.audit.log({ userId, action: `resume.suggestion_${b.state}`, entity: 'resume', entityId: String(s.resumeId), meta: { action: s.action, by: s.by } });
    const r = resume ?? (await this.drafts.find(userId, String(s.resumeId)));
    return { suggestion: this.show(done ?? { ...s, ...set }, r), resume };
  }
}

@ApiTags('resumes')
@Controller()
export class ResumeSuggestionsController {
  constructor(private readonly svc: ResumeSuggestions) {}

  @AgentTask('resume', 'Suggest wording for a resume')
  @Post('resumes/:id/suggestions')
  ask(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(askSchema)) b: SuggestAsk) {
    return this.svc.ask(u.id, id, b);
  }
  @Get('resumes/:id/suggestions')
  list(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Query(new ZodPipe(listQuery)) q: { state?: string }) {
    return this.svc.list(u.id, id, q.state);
  }
  /** Only a person at the app decides; access tokens for assistants cannot come here. */
  @Patch('resume-suggestions/:id')
  decide(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(decideSchema)) b: z.infer<typeof decideSchema>) {
    return this.svc.decide(u.id, id, b);
  }
}
