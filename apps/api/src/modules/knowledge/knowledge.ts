import { Body, Controller, Get, Injectable, Logger, Module, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { GOAL_KIND_LABELS, JOURNAL_KIND_LABELS, type GoalKind, type JournalKind, KNOWLEDGE_SOURCES, chunkText, cosine, knowledgeSettingsSchema, type KnowledgeSource } from '@careeros/shared';
import { hashText } from '@careeros/ai';
import { z } from 'zod';
import { AuthUser, CurrentUser, ZodPipe, oid } from '../../common/common';
import { DbService } from '../../database/database.module';
import { AiModule, AiService } from '../ai/ai';
import { ProfileModule, ProfileService } from '../profile/profile';

export interface RetrievedChunk {
  id: string;
  sourceType: string;
  sourceId: string;
  title: string;
  text: string;
  score: number;
  /** Where the record can be opened. */
  href: string;
  indexedAt: Date | null;
}

interface Entry {
  id: string;
  title: string;
  text: string;
  metadata?: Record<string, unknown>;
}
interface IndexResult {
  newChunks: number;
  removed: number;
  total: number;
  ms: number;
}

/** Collections (DbService names) behind each source. */
const BEHIND: Record<KnowledgeSource, string[]> = { profile: ['profiles'], profile_item: ['items'], achievement: ['achievements', 'documents', 'repos', 'items'], github: ['repos'], document: ['documents'], application_document: ['appDocs'], interview: ['preps', 'interviews'], application: ['applications'], company: ['companies'], contact: ['recruiters'], goal: ['goals', 'learning'], journal: ['journal', 'meetings'] };

const MIN_SCORE = 0.15;
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const lines = (...xs: unknown[]) => xs.filter(Boolean).join('\n');
const day = (d: Date | string) => new Date(d).toISOString().slice(0, 10);
const versionOf = (title: string, text: string) => hashText(`${title}\n${text}`);
const achievementEntry = (a: any): Entry => ({ id: String(a._id), title: `Achievement: ${a.title}`, text: lines(a.title, a.situation, a.task, a.action, a.result) });

function hrefOf(c: any): string {
  switch (c.sourceType as KnowledgeSource) {
    case 'achievement':
      return '/evidence';
    case 'github':
      return '/github';
    case 'document':
      return `/documents?open=upload:${c.sourceId}`;
    case 'application_document':
      return '/applications';
    case 'application':
      return `/applications/${c.sourceId}`;
    case 'interview':
      return '/interviews';
    case 'company':
      return `/companies/${c.sourceId}`;
    case 'contact':
      return `/contacts/${c.sourceId}`;
    case 'goal':
      return c.metadata?.learning ? '/learning' : `/goals?open=${c.sourceId}`;
    case 'journal':
      return c.metadata?.meeting ? `/journal?tab=meetings&open=${c.sourceId}` : `/journal?open=${c.sourceId}`;
    default:
      return '/profile';
  }
}

/**
 * Vector store abstraction. The default implementation keeps embeddings in MongoDB and scores
 * in-process (a personal knowledge base is a few hundred chunks). Swap for Qdrant/Atlas later.
 */
export interface VectorStore {
  upsert(userId: string, sourceType: KnowledgeSource, sourceId: string, title: string, text: string, metadata?: Record<string, unknown>): Promise<number>;
  remove(userId: string, sourceType: string, sourceId?: string): Promise<void>;
  search(userId: string, query: string, opts?: { k?: number; sourceTypes?: string[] }): Promise<RetrievedChunk[]>;
}

@Injectable()
export class KnowledgeService implements VectorStore {
  private readonly logger = new Logger('Knowledge');
  constructor(
    private readonly db: DbService,
    private readonly ai: AiService,
    private readonly profiles: ProfileService,
  ) {}

  /** Index one record now. Does nothing when its source is switched off or its text has not changed. */
  async upsert(userId: string, sourceType: KnowledgeSource, sourceId: string, title: string, text: string, metadata: Record<string, unknown> = {}): Promise<number> {
    if (!(await this.enabled(userId)).has(sourceType)) return 0;
    const existing: any = await this.db.chunks.findOne({ userId, sourceType, sourceId }).select('sourceVersion').lean();
    if (existing?.sourceVersion === versionOf(title, text)) return 0;
    return this.write(userId, sourceType, { id: sourceId, title, text, metadata });
  }

  private async write(userId: string, sourceType: KnowledgeSource, e: Entry): Promise<number> {
    const parts = e.text.trim() ? chunkText(e.text, 1200, 150) : [];
    // Embed first: if that fails, the earlier version stays searchable.
    const { vectors, model } = parts.length ? await this.ai.embed(userId, parts.map((p) => `${e.title}\n${p}`)) : { vectors: [], model: '' };
    await this.db.chunks.deleteMany({ userId, sourceType, sourceId: e.id });
    if (parts.length) await this.db.chunks.insertMany(parts.map((p, i) => ({ userId, sourceType, sourceId: e.id, sourceVersion: versionOf(e.title, e.text), title: e.title, text: p, embedding: vectors[i], embeddingModel: model, metadata: e.metadata ?? {}, chunkIndex: i })));
    return parts.length;
  }

  async remove(userId: string, sourceType: string, sourceId?: string) {
    await this.db.chunks.deleteMany({ userId, sourceType, ...(sourceId ? { sourceId } : {}) });
  }

  async search(userId: string, query: string, opts: { k?: number; sourceTypes?: string[] } = {}): Promise<RetrievedChunk[]> {
    const k = Math.min(opts.k ?? 6, 20);
    await this.ensureFresh(userId);
    const on = [...(await this.enabled(userId))].filter((t) => !opts.sourceTypes?.length || opts.sourceTypes.includes(t));
    const filter: Record<string, unknown> = { userId: oid(userId), sourceType: { $in: on } };
    const { vectors, model } = await this.ai.embed(userId, [query]);
    const qv = vectors[0];
    const docs = await this.db.chunks.find({ ...filter, embeddingModel: model }).select('+embedding').limit(5000).lean();
    // keyword channel (Mongo text index) for hybrid retrieval
    let kw: any[] = [];
    try {
      kw = await this.db.chunks.find({ ...filter, $text: { $search: query } }, { score: { $meta: 'textScore' } }).sort({ score: { $meta: 'textScore' } }).limit(20).lean();
    } catch {
      kw = [];
    }
    const kwRank = new Map(kw.map((d: any, i: number) => [String(d._id), i]));
    const scored = docs.map((d: any) => {
      const dense = cosine(qv, d.embedding ?? []);
      const r = kwRank.get(String(d._id));
      const sparse = r === undefined ? 0 : 1 / (r + 2);
      return { d, score: dense * 0.75 + sparse * 0.5 };
    });
    // include keyword-only hits embedded with a different model
    for (const d of kw) if (!docs.some((x: any) => String(x._id) === String(d._id))) scored.push({ d, score: 0.3 / ((kwRank.get(String(d._id)) ?? 10) + 1) });
    // An achievement is retrievable only while it is ready, shareable and still backed by its evidence.
    const usable = scored.some((x) => x.d.sourceType === 'achievement') ? new Set((await this.profiles.usableAchievements(userId)).map((a) => String(a._id))) : null;
    const perSource = new Map<string, number>();
    const out: RetrievedChunk[] = [];
    // Weakly related records would only be noise in an answer, and in its source list.
    const floor = Math.max(MIN_SCORE, 0.4 * Math.max(0, ...scored.map((x) => x.score)));
    for (const { d, score } of scored.filter((x) => x.score >= floor).sort((a, b) => b.score - a.score)) {
      const key = `${d.sourceType}:${d.sourceId}`;
      if ((perSource.get(key) ?? 0) >= 2 || (d.sourceType === 'achievement' && !usable?.has(String(d.sourceId)))) continue;
      perSource.set(key, (perSource.get(key) ?? 0) + 1);
      out.push({ id: String(d._id), sourceType: d.sourceType, sourceId: d.sourceId, title: d.title, text: d.text, score: Math.round(score * 1000) / 1000, href: hrefOf(d), indexedAt: d.updatedAt ?? null });
      if (out.length >= k) break;
    }
    return out;
  }

  /** Index usable achievements only, so private ones never reach an AI provider through retrieval. */
  async syncAchievements(userId: string): Promise<{ chunks: number; ids: string[] }> {
    const xs = await this.profiles.usableAchievements(userId);
    const ids = xs.map((a) => String(a._id));
    await this.db.chunks.deleteMany({ userId, sourceType: 'achievement', sourceId: { $nin: ids } });
    let chunks = 0;
    for (const e of xs.map(achievementEntry)) chunks += await this.upsert(userId, 'achievement', e.id, e.title, e.text);
    return { chunks, ids };
  }

  // ---------- What is indexed ----------

  /** Sources that are on: the defaults, changed by the user's own choices. */
  async enabled(userId: string): Promise<Set<KnowledgeSource>> {
    const s: any = await this.db.settings.findOne({ userId }).select('knowledge.sources').lean();
    const own = s?.knowledge?.sources ?? {};
    return new Set((Object.keys(KNOWLEDGE_SOURCES) as KnowledgeSource[]).filter((k) => own[k] ?? KNOWLEDGE_SOURCES[k].on));
  }

  async setSources(userId: string, sources: Partial<Record<KnowledgeSource, boolean>>) {
    const set = Object.fromEntries(Object.entries(sources).map(([k, v]) => [`knowledge.sources.${k}`, v]));
    if (Object.keys(set).length) await this.db.settings.updateOne({ userId }, { $set: set }, { upsert: true });
    const off = Object.keys(sources).filter((k) => sources[k as KnowledgeSource] === false);
    if (off.length) await this.db.chunks.deleteMany({ userId, sourceType: { $in: off } });
    if (off.length < Object.keys(sources).length) await this.reindex(userId);
    return this.status(userId);
  }

  /** The records behind each source, as text to index. */
  private readonly readers: Record<KnowledgeSource, (userId: string) => Promise<Entry[]>> = {
    profile: async (userId) => {
      const p: any = await this.db.profiles.findOne({ userId }).lean();
      return p ? [{ id: 'main', title: 'Career profile', text: lines(p.headline, p.summary, p.location && `Location: ${p.location}`, p.softSkills?.length && `Soft skills: ${p.softSkills.join(', ')}`) }] : [];
    },
    profile_item: async (userId) => {
      const items: any[] = await this.db.items.find({ userId, deletedAt: null, verification: { $in: ['verified', 'user'] } }).lean();
      const skills = items.filter((x) => x.type === 'skill');
      return [
        ...items.filter((x) => x.type !== 'skill').map((i) => ({ id: String(i._id), title: `${sentence(String(i.type).replace(/_/g, ' '))}: ${i.title}`, metadata: { type: i.type }, text: lines(i.title, i.organization, i.location, [i.startDate, i.current ? 'Present' : i.endDate].filter(Boolean).join(' – '), i.description, ...(i.bullets ?? []), i.skills?.length && `Skills: ${i.skills.join(', ')}`) })),
        ...(skills.length ? [{ id: 'skills', title: 'Verified skills', text: skills.map((s) => `${s.title} (${s.category ?? 'Other'})`).join('\n') }] : []),
      ];
    },
    achievement: async (userId) => (await this.profiles.usableAchievements(userId)).map(achievementEntry),
    github: async (userId) => ((await this.db.repos.find({ userId, included: true }).lean()) as any[]).map((r) => ({ id: String(r._id), title: `GitHub: ${r.fullName}`, metadata: { url: r.htmlUrl, private: r.private }, text: lines(r.fullName, r.description, r.summary, r.detectedSkills?.length && `Technologies: ${r.detectedSkills.join(', ')}`, r.readmeExcerpt) })),
    application_document: async (userId) => ((await this.db.appDocs.find({ userId, status: 'approved', deletedAt: null }).lean()) as any[]).map((d) => ({ id: String(d._id), title: d.title ?? d.type, text: typeof d.content === 'string' ? d.content : JSON.stringify(d.content) })),
    document: async (userId) => ((await this.db.documents.find({ userId, deletedAt: null, indexInKnowledgeBase: true }).select('+text').lean()) as any[]).map((d) => ({ id: String(d._id), title: d.title, metadata: { category: d.category }, text: d.text ?? '' })),
    interview: async (userId) => {
      const [preps, held]: any[][] = await Promise.all([this.db.preps.find({ userId }).lean(), this.db.interviews.find({ userId, $or: [{ notes: { $nin: [null, ''] } }, { 'questions.0': { $exists: true } }, { feedback: { $nin: [null, ''] } }] }).lean()]);
      return [
        ...preps.map((p) => ({ id: String(p._id), title: `Interview practice: ${p.title}`, text: (p.answers ?? []).filter((a: any) => a.answer).map((a: any) => `Q: ${p.questions?.[a.questionIndex]?.question}\nMy answer: ${a.answer}`).join('\n\n') })).filter((e) => e.text),
        ...held.map((i) => ({ id: String(i._id), title: `Interview notes: ${[i.company, i.title].filter(Boolean).join(', ') || i.type}`, metadata: { interview: true }, text: lines(`${i.type} interview${i.scheduledAt ? ` on ${day(i.scheduledAt)}` : ''}, outcome: ${i.outcome}`, i.notes, ...(i.questions ?? []).map((x: any) => `They asked: ${x.question}${x.answer ? `\nI answered: ${x.answer}` : ''}`), i.feedback && `Their feedback: ${i.feedback}`, i.nextSteps && `Next steps: ${i.nextSteps}`) })),
      ];
    },
    application: async (userId) =>
      ((await this.db.applications.find({ userId, deletedAt: null }).select('title company status appliedAt followUpAt notes outcome source location').lean()) as any[]).map((a) => ({
        id: String(a._id),
        title: `Application: ${a.title}, ${a.company}`,
        metadata: { status: a.status },
        text: lines(`${a.title} at ${a.company}`, `Status: ${a.status.replace(/_/g, ' ')}`, a.appliedAt && `Applied: ${day(a.appliedAt)}`, a.followUpAt && `Follow-up: ${day(a.followUpAt)}`, a.location, a.outcome?.result && `Outcome: ${a.outcome.result}${a.outcome.reason ? ` (${a.outcome.reason})` : ''}`, a.notes),
      })),
    company: async (userId) =>
      ((await this.db.companies.find({ userId }).lean()) as any[]).map((c) => ({
        id: String(c._id),
        title: `Company: ${c.name}`,
        metadata: { stage: c.stage },
        text: lines(c.name, `Stage on your list: ${c.stage.replace(/_/g, ' ')}`, c.industry && `Industry: ${c.industry}`, c.size && `Size: ${c.size}`, c.headquarters && `Headquarters: ${c.headquarters}`, c.products?.length && `Products: ${c.products.join(', ')}`, ...(c.research ?? []).map((r: any) => `${r.topic.replace(/_/g, ' ')}: ${r.text}${r.sourceUrl ? ` (source: ${r.sourceUrl})` : ' (own note)'}`), c.notes),
      })),
    goal: async (userId) => {
      const [goals, learning]: any[][] = await Promise.all([this.db.goals.find({ userId, deletedAt: null }).lean(), this.db.learning.find({ userId, deletedAt: null }).lean()]);
      return [
        ...goals.map((g) => ({ id: String(g._id), title: `Goal: ${g.title}`, metadata: { status: g.status }, text: lines(g.title, `${GOAL_KIND_LABELS[g.kind as GoalKind] ?? g.kind}, ${g.status}, ${day(g.startDate)} to ${day(g.targetDate)}`, g.description, ...(g.criteria ?? []).map((c: any) => `Criterion: ${c.text}`), ...(g.reviews ?? []).filter((r: any) => r.note).map((r: any) => `Review ${day(r.at)}: ${r.note}`)) })),
        ...learning.map((l) => ({ id: String(l._id), title: `Learning: ${l.title}`, metadata: { learning: true, status: l.status }, text: lines(l.title, l.provider, `Status: ${l.status.replace('_', ' ')}`, l.skills?.length && `Skills: ${l.skills.join(', ')}`, l.notes, ...(l.sessions ?? []).filter((x: any) => x.note).map((x: any) => `${day(x.at)}: ${x.note}`)) })),
      ];
    },
    // Off unless the user turns it on. Sensitive entries stay out even then.
    journal: async (userId) => {
      const [entries, meetings]: any[][] = await Promise.all([this.db.journal.find({ userId, sensitive: { $ne: true } }).lean(), this.db.meetings.find({ userId, sensitive: { $ne: true } }).lean()]);
      return [
        ...entries.map((e) => ({ id: String(e._id), title: `Journal, ${e.date}: ${JOURNAL_KIND_LABELS[e.kind as JournalKind] ?? e.kind}`, text: lines(e.text, e.result && `Result: ${e.result}`, e.people?.length && `With: ${e.people.join(', ')}`, e.skills?.length && `Skills: ${e.skills.join(', ')}`) })),
        ...meetings.map((m) => ({ id: String(m._id), title: `Meeting, ${m.date}: ${m.title}`, metadata: { meeting: true }, text: lines(m.title, m.participants?.length && `With: ${m.participants.join(', ')}`, m.notes, ...(m.decisions ?? []).map((d: string) => `Decision: ${d}`), ...(m.actions ?? []).map((a: any) => `Action${a.owner ? ` (${a.owner})` : ''}: ${a.text}${a.done ? ' (done)' : a.dueAt ? `, due ${a.dueAt}` : ''}`)) })),
      ];
    },
    // Off unless the user turns it on. Email addresses, phone numbers and profile links are left out on purpose.
    contact: async (userId) =>
      ((await this.db.recruiters.find({ userId, deletedAt: null, status: { $ne: 'do_not_contact' } }).select('name role company category tags goal notes lastContactedAt nextFollowUpAt communications').lean()) as any[]).map((c) => ({
        id: String(c._id),
        title: `Contact: ${c.name}`,
        text: lines([c.name, c.role, c.company].filter(Boolean).join(', '), c.category && `Category: ${c.category}`, c.tags?.length && `Tags: ${c.tags.join(', ')}`, c.goal && `Goal: ${c.goal}`, c.lastContactedAt && `Last contact: ${day(c.lastContactedAt)}`, c.nextFollowUpAt && `Follow-up: ${day(c.nextFollowUpAt)}`, c.notes, ...(c.communications ?? []).slice(-10).map((x: any) => `${x.occurredAt ? `${day(x.occurredAt)}: ` : ''}${x.summary ?? ''}`)),
      })),
  };

  // ---------- Keeping it current ----------

  /** Changes whenever a record behind an enabled source is added, edited or deleted. */
  private async signature(userId: string, on: Set<KnowledgeSource>): Promise<string> {
    const u = oid(userId);
    const behind = [...new Set([...on].flatMap((k) => BEHIND[k]))].sort();
    const seen = await Promise.all(behind.map(async (c) => {
      const [r]: any[] = await (this.db as any)[c].aggregate([{ $match: { userId: u } }, { $group: { _id: null, n: { $sum: 1 }, t: { $max: '$updatedAt' } } }]);
      return `${c}:${r?.n ?? 0}:${r?.t ? +r.t : 0}`;
    }));
    return hashText([...on].sort().join(',') + seen.join('|'));
  }

  private readonly running = new Map<string, Promise<IndexResult>>();

  /** Bring the index up to date. Only entries whose text changed are embedded again. Two calls at once share one run. */
  reindex(userId: string): Promise<IndexResult> {
    const cur = this.running.get(userId);
    if (cur) return cur;
    const p = this.build(userId).finally(() => this.running.delete(userId));
    this.running.set(userId, p);
    return p;
  }

  private async build(userId: string): Promise<IndexResult> {
    const t0 = Date.now();
    const on = await this.enabled(userId);
    const sig = await this.signature(userId, on);
    // The model in use now: entries embedded by another one cannot be compared with a question and are done again.
    const { model } = await this.ai.embed(userId, ['ready']);
    const have = new Map<string, string>();
    for (const c of (await this.db.chunks.find({ userId }).select('sourceType sourceId sourceVersion embeddingModel').lean()) as any[]) have.set(`${c.sourceType}:${c.sourceId}`, c.embeddingModel === model ? c.sourceVersion : '');
    const seen = new Set<string>();
    let chunks = 0;
    for (const type of on) {
      for (const e of await this.readers[type](userId)) {
        if (!e.text.trim()) continue;
        const key = `${type}:${e.id}`;
        seen.add(key);
        if (have.get(key) !== versionOf(e.title, e.text)) chunks += await this.write(userId, type, e);
      }
    }
    const stale = [...have.keys()].filter((k) => !seen.has(k));
    for (const k of stale) {
      const i = k.indexOf(':');
      await this.db.chunks.deleteMany({ userId, sourceType: k.slice(0, i), sourceId: k.slice(i + 1) });
    }
    await this.db.settings.updateOne({ userId }, { $set: { 'knowledge.signature': sig, 'knowledge.indexedAt': new Date() } }, { upsert: true });
    this.logger.log(`reindex user=${userId} new_chunks=${chunks} removed=${stale.length} in ${Date.now() - t0}ms`);
    return { newChunks: chunks, removed: stale.length, total: await this.db.chunks.countDocuments({ userId }), ms: Date.now() - t0 };
  }

  /** Update the index when records changed since the last run. Waits a few seconds at most; a longer run goes on in the background. */
  async ensureFresh(userId: string, waitMs = 5000): Promise<boolean> {
    const s: any = await this.db.settings.findOne({ userId }).select('knowledge').lean();
    if (s?.knowledge?.signature && s.knowledge.signature === (await this.signature(userId, await this.enabled(userId)))) return true;
    const done = this.reindex(userId).then(() => true, (e) => {
      this.logger.warn(`reindex failed: ${(e as Error).message}`);
      return false;
    });
    return Promise.race([done, new Promise<boolean>((r) => setTimeout(() => r(false), waitMs).unref())]);
  }

  async status(userId: string) {
    const [on, rows, s]: [Set<KnowledgeSource>, any[], any] = await Promise.all([this.enabled(userId), this.stats(userId), this.db.settings.findOne({ userId }).select('knowledge').lean()]);
    return {
      indexedAt: s?.knowledge?.indexedAt ?? null,
      total: rows.reduce((n, r) => n + r.chunks, 0),
      models: [...new Set(rows.map((r) => r.embeddingModel))],
      sources: (Object.keys(KNOWLEDGE_SOURCES) as KnowledgeSource[]).map((k) => ({ key: k, label: KNOWLEDGE_SOURCES[k].label, note: KNOWLEDGE_SOURCES[k].note, on: on.has(k), chunks: rows.filter((r) => r.sourceType === k).reduce((n, r) => n + r.chunks, 0) })),
    };
  }

  async stats(userId: string) {
    const rows = await this.db.chunks.aggregate([{ $match: { userId: oid(userId) } }, { $group: { _id: { t: '$sourceType', m: '$embeddingModel' }, chunks: { $sum: 1 }, updated: { $max: '$updatedAt' } } }]);
    return rows.map((r: any) => ({ sourceType: r._id.t, embeddingModel: r._id.m, chunks: r.chunks, updatedAt: r.updated }));
  }
}

const searchSchema = z.object({ query: z.string().trim().min(2).max(500), k: z.number().int().min(1).max(20).optional(), sourceTypes: z.array(z.string().max(40)).max(12).optional() });

@ApiTags('knowledge')
@Controller('knowledge')
export class KnowledgeController {
  constructor(private readonly kb: KnowledgeService) {}
  @Get('stats')
  stats(@CurrentUser() u: AuthUser) {
    return this.kb.stats(u.id);
  }
  @Get('sources')
  sources(@CurrentUser() u: AuthUser) {
    return this.kb.status(u.id);
  }
  @Put('sources')
  setSources(@CurrentUser() u: AuthUser, @Body(new ZodPipe(knowledgeSettingsSchema)) body: z.infer<typeof knowledgeSettingsSchema>) {
    return this.kb.setSources(u.id, body.sources);
  }
  @Post('reindex')
  reindex(@CurrentUser() u: AuthUser) {
    return this.kb.reindex(u.id);
  }
  @Post('search')
  search(@CurrentUser() u: AuthUser, @Body(new ZodPipe(searchSchema)) body: z.infer<typeof searchSchema>) {
    return this.kb.search(u.id, body.query, { k: body.k, sourceTypes: body.sourceTypes });
  }
}

@Module({ imports: [AiModule, ProfileModule], providers: [KnowledgeService], controllers: [KnowledgeController], exports: [KnowledgeService] })
export class KnowledgeModule {}
