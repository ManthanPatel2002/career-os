import { Body, Controller, Get, Injectable, Logger, Module, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { chunkText, cosine } from '@careeros/shared';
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
}

/**
 * Vector store abstraction. The default implementation keeps embeddings in MongoDB and scores
 * in-process (a personal knowledge base is a few hundred chunks). Swap for Qdrant/Atlas later.
 */
export interface VectorStore {
  upsert(userId: string, sourceType: string, sourceId: string, title: string, text: string, metadata?: Record<string, unknown>): Promise<number>;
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

  async upsert(userId: string, sourceType: string, sourceId: string, title: string, text: string, metadata: Record<string, unknown> = {}): Promise<number> {
    const version = hashText(`${title}\n${text}`);
    const existing = await this.db.chunks.findOne({ userId, sourceType, sourceId }).lean();
    if (existing && (existing as any).sourceVersion === version) return 0;
    await this.db.chunks.deleteMany({ userId, sourceType, sourceId });
    if (!text.trim()) return 0;
    const parts = chunkText(text, 1200, 150);
    const { vectors, model } = await this.ai.embed(userId, parts.map((p) => `${title}\n${p}`));
    await this.db.chunks.insertMany(parts.map((p, i) => ({ userId, sourceType, sourceId, sourceVersion: version, title, text: p, embedding: vectors[i], embeddingModel: model, metadata, chunkIndex: i })));
    return parts.length;
  }

  async remove(userId: string, sourceType: string, sourceId?: string) {
    await this.db.chunks.deleteMany({ userId, sourceType, ...(sourceId ? { sourceId } : {}) });
  }

  async search(userId: string, query: string, opts: { k?: number; sourceTypes?: string[] } = {}): Promise<RetrievedChunk[]> {
    const k = Math.min(opts.k ?? 6, 20);
    const filter: Record<string, unknown> = { userId: oid(userId) };
    if (opts.sourceTypes?.length) filter.sourceType = { $in: opts.sourceTypes };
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
    for (const { d, score } of scored.sort((a, b) => b.score - a.score)) {
      const key = `${d.sourceType}:${d.sourceId}`;
      if ((perSource.get(key) ?? 0) >= 2 || (d.sourceType === 'achievement' && !usable?.has(String(d.sourceId)))) continue;
      perSource.set(key, (perSource.get(key) ?? 0) + 1);
      out.push({ id: String(d._id), sourceType: d.sourceType, sourceId: d.sourceId, title: d.title, text: d.text, score: Math.round(score * 1000) / 1000 });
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
    for (const a of xs) chunks += await this.upsert(userId, 'achievement', String(a._id), `Achievement: ${a.title}`, [a.title, a.situation, a.task, a.action, a.result].filter(Boolean).join('\n'));
    return { chunks, ids };
  }

  /** Rebuild the index from verified profile data, GitHub summaries, approved documents and uploads. */
  async reindex(userId: string) {
    const t0 = Date.now();
    let chunks = 0;
    const profile: any = await this.db.profiles.findOne({ userId }).lean();
    const seen = new Set<string>();
    if (profile) {
      const text = [profile.headline, profile.summary, profile.location ? `Location: ${profile.location}` : '', profile.softSkills?.length ? `Soft skills: ${profile.softSkills.join(', ')}` : ''].filter(Boolean).join('\n');
      chunks += await this.upsert(userId, 'profile', 'main', 'Career profile', text);
      seen.add('profile:main');
    }
    const items: any[] = await this.db.items.find({ userId, deletedAt: null, verification: { $in: ['verified', 'user'] } }).lean();
    for (const i of items.filter((x) => x.type !== 'skill')) {
      const text = [i.title, i.organization, i.location, [i.startDate, i.current ? 'Present' : i.endDate].filter(Boolean).join(' – '), i.description, ...(i.bullets ?? []), i.skills?.length ? `Technologies: ${i.skills.join(', ')}` : ''].filter(Boolean).join('\n');
      chunks += await this.upsert(userId, 'profile_item', String(i._id), `${i.type}: ${i.title}`, text, { type: i.type });
      seen.add(`profile_item:${i._id}`);
    }
    const vault = await this.syncAchievements(userId);
    chunks += vault.chunks;
    for (const id of vault.ids) seen.add(`achievement:${id}`);
    const skills = items.filter((x) => x.type === 'skill');
    if (skills.length) {
      chunks += await this.upsert(userId, 'profile_item', 'skills', 'Verified skills', skills.map((s) => `${s.title} (${s.category ?? 'Other'})${s.evidence?.length ? ` — evidence: ${s.evidence.join('; ')}` : ''}`).join('\n'));
      seen.add('profile_item:skills');
    }
    const repos: any[] = await this.db.repos.find({ userId, included: true }).lean();
    for (const r of repos) {
      const text = [r.fullName, r.description, r.summary, r.detectedSkills?.length ? `Technologies: ${r.detectedSkills.join(', ')}` : '', r.readmeExcerpt].filter(Boolean).join('\n');
      chunks += await this.upsert(userId, 'github', String(r._id), `GitHub: ${r.fullName}`, text, { url: r.htmlUrl, private: r.private });
      seen.add(`github:${r._id}`);
    }
    const docs: any[] = await this.db.appDocs.find({ userId, status: 'approved', deletedAt: null }).lean();
    for (const d of docs) {
      const text = typeof d.content === 'string' ? d.content : JSON.stringify(d.content);
      chunks += await this.upsert(userId, 'application_document', String(d._id), d.title ?? d.type, text);
      seen.add(`application_document:${d._id}`);
    }
    const uploads: any[] = await this.db.documents.find({ userId, deletedAt: null, indexInKnowledgeBase: true }).select('+text').lean();
    for (const d of uploads) {
      chunks += await this.upsert(userId, 'document', String(d._id), d.title, d.text ?? '');
      seen.add(`document:${d._id}`);
    }
    const preps: any[] = await this.db.preps.find({ userId }).lean();
    for (const p of preps) {
      const approved = (p.answers ?? []).filter((a: any) => a.answer);
      if (!approved.length) continue;
      const text = approved.map((a: any) => `Q: ${p.questions?.[a.questionIndex]?.question}\nMy answer: ${a.answer}`).join('\n\n');
      chunks += await this.upsert(userId, 'interview', String(p._id), `Interview practice: ${p.title}`, text);
      seen.add(`interview:${p._id}`);
    }
    // delete stale chunks whose source no longer exists or is no longer verified
    const all = await this.db.chunks.find({ userId }).select('sourceType sourceId').lean();
    const stale = all.filter((c: any) => !seen.has(`${c.sourceType}:${c.sourceId}`)).map((c: any) => c._id);
    if (stale.length) await this.db.chunks.deleteMany({ _id: { $in: stale } });
    this.logger.log(`reindex user=${userId} new_chunks=${chunks} removed=${stale.length} in ${Date.now() - t0}ms`);
    return { newChunks: chunks, removed: stale.length, total: await this.db.chunks.countDocuments({ userId }), ms: Date.now() - t0 };
  }

  async stats(userId: string) {
    const rows = await this.db.chunks.aggregate([{ $match: { userId: oid(userId) } }, { $group: { _id: { t: '$sourceType', m: '$embeddingModel' }, chunks: { $sum: 1 }, updated: { $max: '$updatedAt' } } }]);
    return rows.map((r: any) => ({ sourceType: r._id.t, embeddingModel: r._id.m, chunks: r.chunks, updatedAt: r.updated }));
  }
}

const searchSchema = z.object({ query: z.string().trim().min(2).max(500), k: z.number().int().min(1).max(20).optional() });

@ApiTags('knowledge')
@Controller('knowledge')
export class KnowledgeController {
  constructor(private readonly kb: KnowledgeService) {}
  @Get('stats')
  stats(@CurrentUser() u: AuthUser) {
    return this.kb.stats(u.id);
  }
  @Post('reindex')
  reindex(@CurrentUser() u: AuthUser) {
    return this.kb.reindex(u.id);
  }
  @Post('search')
  search(@CurrentUser() u: AuthUser, @Body(new ZodPipe(searchSchema)) body: z.infer<typeof searchSchema>) {
    return this.kb.search(u.id, body.query, { k: body.k });
  }
}

@Module({ imports: [AiModule, ProfileModule], providers: [KnowledgeService], controllers: [KnowledgeController], exports: [KnowledgeService] })
export class KnowledgeModule {}
