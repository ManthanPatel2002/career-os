import { Injectable, Logger } from '@nestjs/common';
import { GROUP, LlmError, NoProviderError, asReading, checkExplained, checkReport, contractOf, hashText, listingText, promptId, readItems, researchExplainPrompt, researchExplainSchema, researchPlanPrompt, researchPlanSchema, researchReadPrompt, researchReadSchema, researchReportPrompt, researchReportSchema, samePair, sortPost, withPlanWords, wrapUntrusted, type AgentKey, type AiWork, type DecisionQuestion, type ExplainItem, type ResearchRead, type TextClass } from '@careeros/ai';
import { ADAPTERS } from '@careeros/integrations';
import { classifyLocation, emptyOpening, planLines, postSkills, withAi, type Fact, type LocationPreferences, type OpeningFacts, type PostReading, type ResearchPlan } from '@careeros/shared';
import { agentStep } from '../../common/agent-run';
import { oid } from '../../common/common';
import { DbService } from '../../database/database.module';
import { AiService } from '../ai/ai';
import { ProfileService } from '../profile/profile';

/** Openings that are read by a model in one research, and doubtful posts and pairs that are sorted. The rest waits. */
export const READ_MOST = 60;
const SORT_MOST = 20;
/** After this many groups without an answer the rest is left for later. */
const GIVE_UP = 2;
const AGAIN = 15 * 60_000;
/** How often waiting work is taken up again before it is given up. */
export const WAIT_TRIES = 4;
const NEED = ['workMode', 'years', 'skills', 'employment', 'place'] as const;
/** Details you corrected yourself. A model never changes them. */
const closedBy = (j: any): string[] => (j.corrections ?? []).flatMap((c: any) => (c.field === 'skill' ? [`skill:${c.skill.toLowerCase()}`] : c.field === 'place' ? ['places', 'place'] : c.field === 'work' ? ['work', 'workMode'] : [c.field]));
/** Sources whose terms allow a short copy only: their texts stay here. */
const STAYS = ADAPTERS.filter((a) => a.info.keepHours).map((a) => a.info.key);
const PICK = 'title company companyNorm location country description authorName workMode locationTier indiaEligible city kind origin requirements salary employmentType facts aiRead corrections';

export interface Waiting { left: number; at: Date | null; why: string; tries?: number }
/** What stopped the AI part. `at`: when it goes on by itself; null when it needs you. */
interface Stop { why: string; at: Date | null }

/**
 * The part of a research that a model may help with. Rules have done their work before. Nothing here can lose an opening:
 * whatever fails stays as the rules left it, and what the free quota does not allow today waits.
 */
@Injectable()
export class ResearchAi {
  private readonly log = new Logger('ResearchAi');
  constructor(
    private readonly db: DbService,
    private readonly ai: AiService,
    private readonly profile: ProfileService,
  ) {}

  private limits(agent: AgentKey) {
    return contractOf(agent)!;
  }
  private stopOf(e: unknown): Stop {
    if (e instanceof NoProviderError) return { why: e.message, at: e.retryAt };
    if (e instanceof LlmError) {
      if (e.kind === 'quota_day') return { why: 'The free AI requests of today are used up.', at: e.retryAt ?? new Date(Date.now() + AGAIN) };
      if (['busy', 'timeout', 'rate_minute'].includes(e.kind)) return { why: 'The free models did not answer.', at: new Date(Math.max(Date.now() + AGAIN, +(e.retryAt ?? 0))) };
      return { why: e.message.slice(0, 200), at: null };
    }
    throw e;
  }
  /** May this work be done now? No request is made for the answer. */
  async ready(userId: string, work: AiWork, data: TextClass = 'public') {
    return this.ai.state(userId, data, { work, budget: 'research' });
  }
  /** What the research has used, counted from the requests themselves. */
  async tally(userId: string, runId: string): Promise<void> {
    const rows: any[] = await this.db.aiUsage.aggregate([{ $match: { userId: oid(userId), researchRunId: oid(runId) } }, { $group: { _id: '$model', n: { $sum: 1 }, ok: { $sum: { $cond: ['$ok', 1, 0] } }, i: { $sum: '$inputTokens' }, o: { $sum: '$outputTokens' } } }, { $sort: { ok: -1, _id: 1 } }]);
    const sum = (k: string) => rows.reduce((t, r) => t + r[k], 0);
    await this.db.researchRuns.updateOne({ _id: runId, userId }, { $set: { 'ai.requests': sum('n'), 'ai.inputTokens': sum('i'), 'ai.outputTokens': sum('o'), 'ai.models': rows.filter((r) => r.ok).map((r) => r._id) } });
  }
  async note(userId: string, runId: string, note: string | null, waiting: Waiting | null): Promise<void> {
    await this.db.researchRuns.updateOne({ _id: runId, userId }, { $set: { 'ai.note': note ?? '', 'ai.waiting': waiting } });
  }

  // ---------- the words of the question ----------

  /** Only words that the rules did not understand are asked about, never your whole sentence, and never your name. */
  async understand(userId: string, runId: string, plan: ResearchPlan, signal: AbortSignal): Promise<{ plan: ResearchPlan; added: number }> {
    const me: any = await this.db.profiles.findOne({ userId }).select('fullName').lean();
    const mine = new Set(String(me?.fullName ?? '').toLowerCase().split(/\s+/));
    const words = plan.unread.filter((w) => !mine.has(w.toLowerCase())).slice(0, 20);
    if (!words.length || !(await this.ready(userId, 'understand')).ready) return { plan, added: 0 };
    try {
      const known = planLines(plan).filter((l) => ['titles', 'skills', 'places', 'companies'].includes(l.key)).map((l) => `${l.label}: ${l.value}`).join('. ');
      const r = await this.ai.structured(userId, { task: 'research_plan', messages: researchPlanPrompt(words, known), containsPersonalData: false, temperature: 0, maxTokens: 1500, deadlineMs: this.limits('planner').timeMs, signal }, researchPlanSchema, { budget: 'research', runId });
      const next = withPlanWords({ ...plan, unread: words }, r.data);
      next.unread = plan.unread.filter((w) => !words.includes(w) || next.unread.includes(w));
      return { plan: next, added: next.byAi.length - plan.byAi.length };
    } catch (e) {
      this.log.debug(`words: ${this.stopOf(e).why}`);
      return { plan, added: 0 };
    }
  }

  // ---------- reading in groups ----------

  /** What the rules left open in an opening that is long enough to say more. */
  static open(j: any): string[] {
    if ((j.description ?? '').length < 80) return [];
    const r = j.requirements ?? {};
    const have = { workMode: j.workMode && j.workMode !== 'unknown', years: r.minYears != null || j.facts?.years, skills: r.requiredSkills?.length || r.preferredSkills?.length || j.facts?.skills, employment: j.employmentType && j.employmentType !== 'unknown', place: j.location };
    const said = closedBy(j);
    return NEED.filter((k) => !have[k] && !said.includes(k));
  }

  /** The openings a model should read, the ones that need it most first. Read ones do not come again until their text changes. */
  async candidates(userId: string, results: any[]): Promise<any[]> {
    const main = results.filter((r) => r.group !== 'other');
    const jobs: any[] = await this.db.jobs.find({ userId, _id: { $in: main.map((r) => r.jobId) }, hidden: { $ne: true }, mergedInto: null, source: { $nin: STAYS } }).select(PICK).lean();
    const of = new Map(main.map((r) => [String(r.jobId), r]));
    const rank = (j: any) => { const r = of.get(String(j._id))!; return (r.group === 'check' ? 1000 : 0) + (r.score ?? 0); };
    return jobs.filter((j) => !j.aiRead && ResearchAi.open(j).length).sort((a, b) => rank(b) - rank(a) || String(a._id).localeCompare(String(b._id)));
  }

  /** Reads openings, ten in one request, and stores what stands in their own words. Returns which ones changed. */
  async read(userId: string, runId: string, list: any[], prefs: LocationPreferences, signal: AbortSignal, onGroup?: () => Promise<void>): Promise<{ read: number; changed: string[]; refused: number; left: number; stop: Stop | null }> {
    const out = { read: 0, changed: [] as string[], refused: 0, left: 0, stop: null as Stop | null };
    const work = list.slice(0, READ_MOST);
    const items = await Promise.all(work.map(async (j) => { const text = listingText(j); return { j, text, key: await this.ai.cacheKey(userId, 'research_read', [promptId('research_read'), hashText(text)]) }; }));
    const known = await this.ai.known(userId, items.map((i) => i.key));
    const done = async (i: (typeof items)[number], value: ResearchRead, model: string) => { const r = await this.apply(userId, i.j, value, model, prefs); out.read++; out.refused += r.refused; if (r.used) out.changed.push(String(i.j._id)); };
    for (const i of items) if (known.has(i.key)) await done(i, known.get(i.key)!.value, known.get(i.key)!.model);
    const todo = items.filter((i) => !known.has(i.key));
    if (known.size && !todo.length) await this.db.researchRuns.updateOne({ _id: runId, userId }, { $inc: { 'ai.saved': 1 } });
    const until = Date.now() + this.limits('job_intelligence').timeMs;
    let bad = 0;
    let at = 0;
    for (; at < todo.length && bad < GIVE_UP && Date.now() < until && !signal.aborted; at += GROUP) {
      const group = todo.slice(at, at + GROUP).map((x, n) => ({ ...x, n: n + 1 }));
      try {
        const r = await agentStep('job_intelligence', 'research.read', () => this.ai.structured(userId, { task: 'research_read', messages: researchReadPrompt(group), containsPersonalData: false, temperature: 0, maxTokens: 8000, items: group.length, signal }, researchReadSchema, { budget: 'research', runId, patient: true, fresh: true }), 'prepare');
        const by = readItems(r.data, group.map((g) => g.n));
        await this.ai.keep(userId, group.filter((g) => by.has(g.n)).map((g) => ({ key: g.key, value: by.get(g.n) })), 'research_read', r.response.model);
        for (const g of group) if (by.has(g.n)) await done(g, by.get(g.n)!, r.response.model);
        // A listing the model left out is not asked about again and again: the rules' reading stands.
        const missed = group.filter((g) => !by.has(g.n));
        if (missed.length) await this.db.jobs.updateMany({ userId, _id: { $in: missed.map((g) => g.j._id) } }, { $set: { aiRead: { at: new Date(), model: r.response.model, facts: [], refused: 0, silent: true } } });
      } catch (e) {
        if (signal.aborted) break;
        out.stop = this.stopOf(e);
        out.left += group.length;
        bad++;
        // Without quota or a model the next group would fail in the same way.
        if (!(e instanceof LlmError) || !e.tryNextModel) { at += GROUP; break; }
      }
      await this.tally(userId, runId);
      await onGroup?.();
    }
    out.left += Math.max(0, todo.length - at) + Math.max(0, list.length - work.length);
    if (out.left && !out.stop) out.stop = { why: list.length > READ_MOST ? `At most ${READ_MOST} openings are read by AI in one go.` : 'There was not enough time for all.', at: new Date(Date.now() + AGAIN) };
    return out;
  }

  /** Fills gaps only. What the rules read stays, and every value needs its words in this very listing. */
  private async apply(userId: string, j: any, value: ResearchRead, model: string, prefs: LocationPreferences): Promise<{ used: number; refused: number }> {
    const whole = `${j.title}\n${j.company ?? ''}\n${j.location ?? ''}\n${j.description ?? ''}`;
    const by = <T>(v: T, quote = ''): Fact<T> => ({ value: v, quote, sure: 'high', by: 'rules' });
    const r = j.requirements ?? {};
    const had = [...(r.requiredSkills ?? []), ...(r.preferredSkills ?? [])];
    const start: OpeningFacts = j.facts?.title ? j.facts : {
      ...emptyOpening(), title: by(j.title), company: j.company ? by(j.company) : null, places: j.location ? by([j.location]) : null, work: j.workMode && j.workMode !== 'unknown' ? by(j.workMode) : null,
      years: r.minYears != null || r.maxYears != null ? by({ min: r.minYears ?? null, max: r.maxYears ?? null }) as OpeningFacts['years'] : null, pay: j.salary?.min != null || j.salary?.max != null ? by(j.salary) : null, employment: j.employmentType && j.employmentType !== 'unknown' ? by(j.employmentType) : null, skills: had.length ? by(had) : null,
    };
    const { reading, refused } = withAi({ kind: 'opening', sure: 'high', reasons: [], openings: [start] } as unknown as PostReading, asReading(value), whole);
    const o = reading.openings[0]!;
    const facts: Array<{ field: string; value: string; quote: string }> = [];
    const set: Record<string, unknown> = {};
    const said = closedBy(j);
    const fresh = <K extends keyof OpeningFacts>(k: K) => { const f = o[k] as Fact<unknown> | null; return f && !said.includes(k) && f.by === 'ai' && f !== start[k] ? f : null; };
    const add = (field: string, v: string, quote: string) => facts.push({ field, value: v.slice(0, 200), quote });
    const work = fresh('work');
    if (work) { set.workMode = work.value; add('work', String(work.value), work.quote); }
    const place = fresh('places');
    if (place) { set.location = (place.value as string[])[0]; add('place', String(set.location), place.quote); }
    if (work || place) {
      const loc = classifyLocation({ location: (set.location as string) ?? j.location, country: j.country, description: j.facts?.title ? '' : j.description, kind: j.kind, remote: (set.workMode ?? j.workMode) === 'remote' ? true : null }, prefs);
      Object.assign(set, { locationTier: loc.tier, indiaEligible: loc.indiaEligible, city: loc.city });
    }
    const company = fresh('company');
    if (company) { set.company = company.value; add('company', String(company.value), company.quote); }
    const pay = fresh('pay');
    if (pay) { set.salary = pay.value; add('pay', pay.quote, pay.quote); }
    const kind = fresh('employment');
    if (kind) { set.employmentType = kind.value; add('employment', String(kind.value).replace('_', ' '), kind.quote); }
    const education = fresh('education');
    if (education) add('education', String(education.value), education.quote);
    const req = { ...r };
    const years = fresh('years') as OpeningFacts['years'];
    if (years) { Object.assign(req, { minYears: years.value.min, maxYears: years.value.max }); add('years', years.value.max != null ? `${years.value.min ?? 0} to ${years.value.max}` : `${years.value.min}+`, years.quote); }
    const more = (o.skills?.value ?? []).filter((k) => !(start.skills?.value ?? []).includes(k) && !said.includes(`skill:${k.toLowerCase()}`));
    if (more.length) { req.requiredSkills = [...(r.requiredSkills ?? []), ...more]; for (const k of more) add('skill', k, value.skills.find((x) => (postSkills(x.value)[0] ?? x.value.trim()) === k)?.quote ?? ''); }
    if (years || more.length) set.requirements = req;
    if (j.facts?.title && facts.length) set.facts = o;
    set.aiRead = { at: new Date(), model, facts, refused };
    await this.db.jobs.updateOne({ _id: j._id, userId }, { $set: set });
    return { used: facts.length, refused };
  }

  // ---------- sorting what the rules could not decide ----------

  private async sort(userId: string, runId: string, agent: AgentKey, texts: string[], ask: (n: number) => DecisionQuestion, signal: AbortSignal) {
    const out = new Map<number, { value: string | boolean; sure: number; model: string }>();
    for (let at = 0; at < texts.length && !signal.aborted; at += GROUP) {
      const part = texts.slice(at, at + GROUP);
      const r = await agentStep(agent, 'research.sort', () => this.ai.decide(userId, { task: 'research_sort', containsPersonalData: false, items: part.length, deadlineMs: this.limits(agent).timeMs, signal, state: part.map((t, i) => wrapUntrusted(`text_${i + 1}`, t, 4000)).join('\n\n'), questions: Object.fromEntries(part.map((_t, i) => [`q${i + 1}`, ask(i + 1)])) }, { budget: 'research', runId, patient: true }), 'prepare');
      part.forEach((_t, i) => { const a = r.answers[`q${i + 1}`]; if (a) out.set(at + i, { value: a.value, sure: Math.round(a.sure * 100) / 100, model: r.model }); });
      await this.tally(userId, runId);
    }
    return out;
  }

  /** Posts the rules could not decide get a hint. The post stays where it is: you decide. */
  async sortPosts(userId: string, runId: string, since: Date, signal: AbortSignal): Promise<{ asked: number; answered: number }> {
    const posts: any[] = await this.db.records.find({ userId, state: 'check', reason: 'unclear', ai: null, text: { $ne: '' }, capturedAt: { $gte: since } }).select('text authorName').sort({ capturedAt: -1 }).limit(SORT_MOST).lean();
    if (!posts.length || !(await this.ready(userId, 'sort')).ready) return { asked: 0, answered: 0 };
    try {
      const got = await this.sort(userId, runId, 'hiring_posts', posts.map((p) => listingText({ title: '', description: p.text, authorName: p.authorName }).trim()), sortPost, signal);
      for (const [i, a] of got) await this.db.records.updateOne({ _id: posts[i]!._id, userId }, { $set: { ai: { kind: a.value, sure: a.sure, model: a.model, at: new Date() } } });
      return { asked: posts.length, answered: got.size };
    } catch (e) {
      this.log.debug(`posts: ${this.stopOf(e).why}`);
      return { asked: posts.length, answered: 0 };
    }
  }

  /** Pairs that may be the same opening get a hint. A model never joins two openings. */
  async sortPairs(userId: string, runId: string, ids: string[], signal: AbortSignal): Promise<{ asked: number; answered: number }> {
    const rows: any[] = await this.db.jobs.find({ userId, _id: { $in: ids }, mergedInto: null, source: { $nin: STAYS }, maybeSame: { $elemMatch: { ai: null } } }).select('title company location description authorName maybeSame').limit(SORT_MOST).lean();
    const pairs = rows.flatMap((j) => j.maybeSame.filter((m: any) => !m.ai).map((m: any) => ({ j, other: String(m.jobId) }))).slice(0, SORT_MOST);
    if (!pairs.length || !(await this.ready(userId, 'sort')).ready) return { asked: 0, answered: 0 };
    const others = new Map(((await this.db.jobs.find({ userId, _id: { $in: pairs.map((p) => p.other) }, source: { $nin: STAYS } }).select('title company location description authorName').lean()) as any[]).map((j) => [String(j._id), j]));
    const there = pairs.filter((p) => others.has(p.other));
    try {
      const got = await this.sort(userId, runId, 'lifecycle', there.map((p) => `First: ${listingText(p.j).slice(0, 1900)}\n\nSecond: ${listingText(others.get(p.other)).slice(0, 1900)}`), samePair, signal);
      for (const [i, a] of got) await this.db.jobs.updateOne({ _id: there[i]!.j._id, userId, 'maybeSame.jobId': oid(there[i]!.other) }, { $set: { 'maybeSame.$.ai': { same: a.value === true, sure: a.sure, model: a.model } } });
      return { asked: there.length, answered: got.size };
    } catch (e) {
      this.log.debug(`pairs: ${this.stopOf(e).why}`);
      return { asked: there.length, answered: 0 };
    }
  }

  // ---------- words about the result ----------

  /** One or two sentences for each of the best ten. Only skills and years go out, without your name or employer. */
  async explain(userId: string, runId: string, results: any[], signal: AbortSignal): Promise<Map<string, string>> {
    const best = results.filter((r) => r.group === 'fits' && r.score != null && !r.words).slice(0, 10);
    if (!best.length || !(await this.ready(userId, 'explain', 'profile')).ready) return new Map();
    const [jobs, matches, years]: [any[], any[], number] = await Promise.all([
      this.db.jobs.find({ userId, _id: { $in: best.map((r) => r.jobId) } }).select('title requirements').lean(),
      this.db.matches.find({ userId, jobId: { $in: best.map((r) => r.jobId) } }).select('jobId result.matchedSkills result.missingSkills').lean(),
      this.profile.totalYears(userId),
    ]);
    const [jobOf, matchOf] = [new Map(jobs.map((j) => [String(j._id), j])), new Map(matches.map((m) => [String(m.jobId), m.result ?? {}]))];
    const items = best.flatMap((r, i): Array<ExplainItem & { id: string }> => {
      const j = jobOf.get(String(r.jobId));
      const m = matchOf.get(String(r.jobId)) ?? {};
      const ask = j?.requirements?.minYears;
      return j ? [{ id: String(r.jobId), n: i + 1, title: j.title, matched: (m.matchedSkills ?? []).slice(0, 12), missing: (m.missingSkills ?? []).slice(0, 8), asksYears: ask != null ? `${ask}+ years` : null, yours: years ? `${years} years` : null }] : [];
    });
    try {
      const r = await agentStep('matching', 'research.explain', () => this.ai.structured(userId, { task: 'research_explain', messages: researchExplainPrompt(items), containsPersonalData: true, data: 'profile', temperature: 0.2, maxTokens: 3000, items: items.length, deadlineMs: this.limits('matching').timeMs, signal }, researchExplainSchema, { budget: 'research', runId, patient: true }), 'prepare');
      const { words } = checkExplained(items, r.data);
      return new Map(items.filter((i) => words.has(i.n)).map((i) => [i.id, words.get(i.n)!]));
    } catch (e) {
      this.log.debug(`explain: ${this.stopOf(e).why}`);
      return new Map();
    }
  }

  /** A short text beside the report. All numbers in it come from the report of the program, or it is not used. */
  async wordsOfReport(userId: string, runId: string, facts: string[], titles: string[], signal: AbortSignal): Promise<string | null> {
    if (!(await this.ready(userId, 'report')).ready) return null;
    try {
      const r = await agentStep('report', 'research.words_of_report', () => this.ai.structured(userId, { task: 'research_report', messages: researchReportPrompt(facts, titles), containsPersonalData: false, temperature: 0.2, maxTokens: 1500, deadlineMs: this.limits('report').timeMs, signal }, researchReportSchema, { budget: 'research', runId, patient: true }), 'prepare');
      return checkReport(r.data.text, facts, titles);
    } catch (e) {
      this.log.debug(`report: ${this.stopOf(e).why}`);
      return null;
    }
  }
}
