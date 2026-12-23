import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  annualPay, assessRisk, canonicalizeUrl, classifyLocation, findSame, payText, jobFingerprint, kindOfWork, looksLikeStartup, normalizeCompany, normalizeTitle,
  placeLine, platformLabel, requirementsFrom, withEdits, wordingFlags, type EditedOpening, type OpeningLike, type PostReading, type Relation, type SameResult,
} from '@careeros/shared';
import { createHash } from 'node:crypto';
import { agentStep } from '../../common/agent-run';
import { escapeRegex } from '../../common/common';
import { oneAtATime } from '../../common/one-at-a-time';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { ProfileService } from '../profile/profile';
import { postInstructions } from './post-reader';

const DAY = 86400_000;
/** Records that point at an opening with `jobId`. */
const LINKED = ['applications', 'outreach', 'appDocs', 'interviews', 'preps', 'applySessions', 'freelance', 'resumes', 'learning', 'clientProjects'] as const;
/** What the kept opening takes over when it has nothing itself. */
const FILL = ['company', 'companyNorm', 'location', 'city', 'country', 'applyUrl', 'salaryText', 'deadline', 'authorName', 'authorUrl', 'authorType', 'contact', 'contactEmail', 'contactPhone', 'contactLink', 'duration', 'budget'] as const;
const LIKE = 'title company location workMode description url applyUrl sources authorName authorUrl contactEmail contactPhone contactLink postedAt firstSeenAt status origin apartFrom hidden mergedInto';
const eq = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const roleHead = (t: string) => normalizeTitle(t).split(' ').at(-1) ?? '';

export type ReadPost = Omit<PostReading, 'openings'> & { openings: EditedOpening[] };
/** The stored reading with your corrections. */
export const readingOf = (rec: any): ReadPost => withEdits(rec.reading, rec.edits);

/** What happens to an opening over time: the same one seen again, posted again, changed, over. Every join can be taken back. */
@Injectable()
export class LifecycleService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly profile: ProfileService,
  ) {}

  private async one(userId: string, id: string): Promise<any> {
    const j = await this.db.jobs.findOne({ _id: id, userId }).lean();
    if (!j) throw new NotFoundException('Job not found');
    return j;
  }

  // ---------- the same opening ----------

  like(j: any): OpeningLike {
    return { id: String(j._id), title: j.title, company: j.company, places: String(j.location ?? '').split(/[,/(]/).map((x) => x.trim()).filter((x) => x && !/^(remote|hybrid\)?)$/i.test(x)), remote: j.workMode === 'remote', text: j.description ?? '', urls: [j.url, ...(j.sources ?? []).map((s: any) => s.url)], email: j.contactEmail, phone: j.contactPhone, applyLink: j.contactLink ?? j.applyUrl, authorUrl: j.authorUrl, authorName: j.authorName, at: j.repostedAt ?? j.postedAt ?? j.firstSeenAt };
  }

  /** An opening read from a post, in the form that is compared. */
  likeOpening(rec: any, r: ReadPost, o: EditedOpening): OpeningLike {
    return { title: o.title?.value ?? '', company: o.company?.value, places: o.places?.value, remote: o.work?.value === 'remote', text: rec.text ?? '', urls: [rec.url], email: r.publisher.email?.value, phone: r.publisher.phone?.value, applyLink: r.publisher.link?.value, authorUrl: rec.authorUrl, authorName: r.publisher.name?.value ?? rec.authorName, at: rec.postedAt ?? rec.capturedAt };
  }

  /** Saved openings worth comparing. The words of the text are compared only for these. */
  private async near(userId: string, x: OpeningLike, not: string[] = []): Promise<OpeningLike[]> {
    const or: object[] = [];
    const co = normalizeCompany(x.company);
    if (co) or.push({ companyNorm: co });
    for (const u of x.urls ?? []) if (u) or.push({ url: u }, { 'sources.url': u }, { canonicalUrl: canonicalizeUrl(u) });
    if (x.email) or.push({ contactEmail: x.email.toLowerCase() });
    if (x.phone) or.push({ contactPhone: x.phone });
    if (x.applyLink) or.push({ contactLink: x.applyLink }, { applyUrl: x.applyLink });
    if (x.authorUrl) or.push({ authorUrl: x.authorUrl });
    if (x.authorName) or.push({ authorName: x.authorName });
    const head = roleHead(x.title);
    // Without a company, a person or an address, only posts with the same role from the last weeks can be told apart.
    if (head.length > 3) or.push({ origin: 'post', title: new RegExp(`\\b${escapeRegex(head)}`, 'i'), createdAt: { $gte: new Date(Date.now() - 90 * DAY) } });
    if (!or.length) return [];
    const rows: any[] = await this.db.jobs.find({ userId, mergedInto: null, _id: { $nin: not }, $or: or }).select(LIKE).sort({ firstSeenAt: -1 }).limit(200).lean();
    return rows.map((r) => this.like(r));
  }

  async find(userId: string, x: OpeningLike, not: string[] = []): Promise<(SameResult & { id: string }) | null> {
    if (!x.title) return null;
    return findSame(x, await this.near(userId, x, not));
  }

  // ---------- risk ----------

  /** Yearly pay of openings with the same kind of role and the same currency. */
  private async comparable(userId: string, title: string, currency: string | null | undefined, not?: unknown): Promise<number[]> {
    const head = roleHead(title);
    if (!currency || head.length < 4) return [];
    const rows: any[] = await this.db.jobs.find({ userId, mergedInto: null, ...(not ? { _id: { $ne: not } } : {}), 'salary.currency': currency, title: new RegExp(`\\b${escapeRegex(head)}`, 'i') }).select('salary').limit(500).lean();
    return rows.map((r) => annualPay(r.salary)).map((y) => y?.min ?? y?.max).filter((v): v is number => v != null);
  }

  async trust(userId: string, j: any, was?: any) {
    return agentStep('risk_check', 'risk.assess', async () => {
      const r = assessRisk({
        text: j.description ?? '', company: j.company, agency: j.authorType === 'agency' || j.authorType === 'recruiter', email: j.contactEmail, links: [j.contactLink, j.applyUrl].filter(Boolean), pay: j.salary?.currency ? j.salary : null,
        comparable: await this.comparable(userId, j.title, j.salary?.currency, j._id), sameTextElsewhere: j.origin === 'post' ? await this.sameText(userId, j.textHash, j.authorName) : 0, reported: was?.own?.verdict === 'suspicious', listing: j.origin !== 'post',
      });
      return { ...r, own: was?.own ?? null, at: new Date() };
    }, 'prepare');
  }

  private async sameText(userId: string, hash: string | undefined, author: string | null | undefined): Promise<number> {
    if (!hash || !author) return 0;
    const names: string[] = await this.db.records.distinct('authorName', { userId, textHash: hash });
    return names.filter((n) => n && n.toLowerCase() !== author.toLowerCase()).length;
  }

  /** What you found out yourself. It is kept beside the level and never hides the reasons. */
  async report(userId: string, id: string, b: { verdict: 'suspicious' | 'real' | null; note?: string | null }) {
    const j = await this.one(userId, id);
    const own = b.verdict ? { verdict: b.verdict, note: b.note ?? null, at: new Date() } : null;
    const trust = await this.trust(userId, await this.withHash(userId, j), { own });
    await this.db.jobs.updateOne({ _id: j._id }, { $set: { trust, riskLevel: trust.level } });
    await this.audit.log({ userId, action: 'job.trust', entity: 'job', entityId: id, meta: { verdict: b.verdict } });
    return { trust };
  }

  private async withHash(userId: string, j: any) {
    if (j.origin !== 'post') return j;
    const rec: any = await this.db.records.findOne({ userId, jobIds: j._id }).select('textHash').sort({ capturedAt: 1 }).lean();
    return { ...j, textHash: rec?.textHash };
  }

  // ---------- from a post to an opening ----------

  /** The opening as it would be saved. Nothing is filled in that the post does not say. */
  async draft(userId: string, rec: any, r: ReadPost, o: EditedOpening) {
    const kind = kindOfWork(o, r.kind);
    const location = placeLine(o);
    const loc = classifyLocation({ location, remote: o.work?.value === 'remote' ? true : null, description: '', kind }, await this.profile.locationPrefs(userId));
    const description: string = rec.text;
    const title = o.title!.value;
    const p = r.publisher;
    const posted = rec.postedAt ? new Date(rec.postedAt) : null;
    const job: any = {
      kind, origin: 'post', platform: rec.platform ?? null, source: rec.source ?? `post:${rec.platform ?? 'other'}`, sourceLabel: rec.sourceLabel ?? (rec.platform ? `${platformLabel(rec.platform)} post` : 'Pasted post'), url: rec.url ?? null, applyUrl: p.link?.value ?? null, canonicalUrl: null,
      title, company: o.company?.value ?? null, companyNorm: normalizeCompany(o.company?.value), location, locationTier: loc.tier, city: loc.city, workMode: o.work?.value ?? 'unknown', indiaEligible: loc.indiaEligible, relocation: loc.relocation,
      startup: r.tags.includes('startup') || looksLikeStartup(description), description, descriptionHash: createHash('sha1').update(description).digest('hex'), employmentType: o.employment?.value ?? 'unknown', experienceText: o.years?.quote || null, salaryText: payText(o.pay), salary: o.pay?.value ?? null, budget: kind === 'freelance' ? payText(o.pay) : null, duration: o.duration?.value ?? null,
      deadline: o.deadline ? new Date(`${o.deadline.value}T23:59:59Z`) : null, tags: r.tags, postedAt: posted, status: posted && Date.now() - +posted > 30 * DAY ? 'possibly_active' : rec.channel === 'source' ? 'active' : 'unverified', fingerprint: jobFingerprint({ title, company: o.company?.value, location }),
      requirements: requirementsFrom(o), facts: { ...o, key: undefined }, authorName: p.name?.value ?? rec.authorName ?? null, authorUrl: rec.authorUrl ?? p.profileUrl ?? null, authorType: p.type?.value ?? null, contact: p.email?.value ?? p.phone?.value ?? p.link?.value ?? null, contactEmail: p.email?.value.toLowerCase() ?? null, contactPhone: p.phone?.value ?? null, contactLink: p.link?.value ?? null, contactWays: p.how?.value ?? [],
      injectionWarnings: postInstructions(description), wordingWarnings: wordingFlags(description).map((f) => f.key), textHash: rec.textHash,
    };
    return job;
  }

  async create(userId: string, rec: any, r: ReadPost, o: EditedOpening): Promise<string> {
    const { textHash: _h, ...job } = await this.draft(userId, rec, r, o);
    const trust = await this.trust(userId, { ...job, textHash: rec.textHash });
    const now = new Date();
    const doc = await this.db.jobs.create({ userId, ...job, trust, riskLevel: trust.level, externalId: `${rec._id}:${o.key}`, sources: [this.place(rec)], firstSeenAt: rec.capturedAt ?? now, lastSeenAt: now, lastVerifiedAt: now, importedManually: rec.channel !== 'source', timesPosted: 1 });
    await this.db.records.updateOne({ _id: rec._id }, { $addToSet: { jobIds: doc._id } });
    return String(doc._id);
  }

  private place(rec: any) {
    return { source: rec.source ?? `post:${rec.platform ?? 'other'}`, externalId: String(rec._id), url: rec.url ?? null, firstSeenAt: rec.capturedAt ?? new Date(), lastSeenAt: new Date() };
  }

  /** The post announces an opening you already have: it becomes one more source of it. */
  joinPost(userId: string, jobId: string, rec: any, r: ReadPost, o: EditedOpening, how: { relation: Relation; why: string[]; by: 'you' | 'rule' }) {
    return oneAtATime(`openings:${userId}`, () => agentStep('lifecycle', 'lifecycle.join', async () => {
      const job = await this.one(userId, jobId);
      const d = await this.draft(userId, rec, r, o);
      const at = rec.postedAt ? new Date(rec.postedAt) : new Date(rec.capturedAt ?? Date.now());
      const set: Record<string, any> = Object.fromEntries(FILL.filter((k) => (job[k] == null || job[k] === '') && d[k] != null).map((k) => [k, d[k]]));
      if (!job.salary?.currency && d.salary) set.salary = d.salary;
      const newer = at > new Date(job.repostedAt ?? job.postedAt ?? job.firstSeenAt ?? 0);
      if (how.relation === 'repost' && newer) {
        Object.assign(set, { repostedAt: at, timesPosted: (job.timesPosted ?? 1) + 1 });
        // Posted again: the place is most likely open again.
        if (['expired', 'closed', 'possibly_active'].includes(job.status)) set.status = rec.channel === 'source' ? 'active' : 'unverified';
      }
      if (how.relation === 'update' && newer && job.origin === 'post') Object.assign(set, { description: d.description, descriptionHash: d.descriptionHash, facts: d.facts, requirements: d.requirements, ...(d.salary ? { salary: d.salary, salaryText: d.salaryText } : {}), ...(d.deadline ? { deadline: d.deadline } : {}) });
      const before = Object.fromEntries(Object.keys(set).map((k) => [k, job[k] ?? null]));
      const place = this.place(rec);
      const m = await this.db.jobMerges.create({ userId, keptId: job._id, recordId: rec._id, otherTitle: d.title, relation: how.relation, why: how.why, by: how.by, before, after: set, sources: [place], moved: { key: o.key } });
      await this.db.jobs.updateOne({ _id: job._id }, { $set: { ...set, lastSeenAt: new Date() }, $push: { sources: place } });
      await this.db.records.updateOne({ _id: rec._id }, { $addToSet: { jobIds: job._id } });
      await this.audit.log({ userId, action: 'job.joined', entity: 'job', entityId: jobId, meta: { record: String(rec._id), relation: how.relation, by: how.by } });
      return { mergeId: String(m._id), jobId };
    }, 'prepare'));
  }

  // ---------- two saved openings ----------

  join(userId: string, keptId: string, otherId: string, how: { relation?: Relation; why?: string[]; by: 'you' | 'rule' }) {
    if (keptId === otherId) throw new BadRequestException('Choose two openings.');
    return oneAtATime(`openings:${userId}`, () => agentStep('lifecycle', 'lifecycle.join', async () => {
      const [kept, other] = await Promise.all([this.one(userId, keptId), this.one(userId, otherId)]);
      if (kept.mergedInto || other.mergedInto) throw new ConflictException('One of them is already joined with another opening.');
      const set: Record<string, any> = Object.fromEntries(FILL.filter((k) => (kept[k] == null || kept[k] === '') && other[k] != null && other[k] !== '').map((k) => [k, other[k]]));
      if (!kept.salary?.currency && other.salary?.currency) set.salary = other.salary;
      if (other.saved && !kept.saved) set.saved = true;
      if (['expired', 'closed'].includes(kept.status) && !['expired', 'closed'].includes(other.status)) set.status = other.status;
      const maybe = (kept.maybeSame ?? []).filter((x: any) => String(x.jobId) !== otherId);
      if (maybe.length !== (kept.maybeSame ?? []).length) set.maybeSame = maybe;
      const before = { ...Object.fromEntries(Object.keys(set).map((k) => [k, kept[k] ?? null])) };
      const sources = (other.sources?.length ? other.sources : [{ source: other.source, externalId: other.externalId, url: other.url, firstSeenAt: other.firstSeenAt, lastSeenAt: other.lastSeenAt }]).filter((s: any) => !(kept.sources ?? []).some((k: any) => k.source === s.source && (k.externalId ?? null) === (s.externalId ?? null) && (k.url ?? null) === (s.url ?? null)));
      const moved: Record<string, unknown[]> = {};
      for (const c of LINKED) if (this.db[c].schema.path('jobId')) moved[c] = (await this.db[c].find({ userId, jobId: other._id }).select('_id').lean()).map((x: any) => x._id);
      moved.recruiters = (await this.db.recruiters.find({ userId, jobIds: other._id }).select('_id jobIds').lean()).filter((x: any) => !x.jobIds.some((j: unknown) => String(j) === keptId)).map((x: any) => x._id);
      moved.records = (await this.db.records.find({ userId, jobIds: other._id }).select('_id').lean()).map((x: any) => x._id);
      // Written first: should CareerOS stop half-way, the undo still knows everything that was to be moved.
      const m = await this.db.jobMerges.create({ userId, keptId: kept._id, otherId: other._id, otherTitle: other.title, relation: how.relation ?? 'same', why: how.why ?? [], by: how.by, before, after: set, sources, moved: { ...moved, hidden: !!other.hidden } });
      await this.relink(userId, moved, other._id, kept._id);
      await this.db.jobs.updateOne({ _id: kept._id }, { $set: { ...set, lastSeenAt: new Date(Math.max(+new Date(kept.lastSeenAt ?? 0), +new Date(other.lastSeenAt ?? 0))) }, ...(sources.length ? { $push: { sources: { $each: sources } } } : {}) });
      await this.db.jobs.updateOne({ _id: other._id }, { $set: { mergedInto: kept._id, hidden: true }, $unset: { maybeSame: 1 } });
      await this.db.jobs.updateMany({ userId, 'maybeSame.jobId': other._id }, { $pull: { maybeSame: { jobId: other._id } } });
      await this.audit.log({ userId, action: 'job.joined', entity: 'job', entityId: keptId, meta: { other: otherId, by: how.by } });
      return { mergeId: String(m._id), jobId: keptId };
    }, 'prepare'));
  }

  private async relink(userId: string, moved: any, from: unknown, to: unknown) {
    for (const c of LINKED) if (moved[c]?.length) await this.db[c].updateMany({ userId, _id: { $in: moved[c] }, jobId: from }, { $set: { jobId: to } });
    if (moved.recruiters?.length) await this.db.recruiters.updateMany({ userId, _id: { $in: moved.recruiters } }, { $addToSet: { jobIds: to } });
    if (moved.records?.length) {
      await this.db.records.updateMany({ userId, _id: { $in: moved.records } }, { $addToSet: { jobIds: to } });
      await this.db.records.updateMany({ userId, _id: { $in: moved.records } }, { $pull: { jobIds: from } });
    }
  }

  /** Takes a join back. What you changed since then stays. Returns the opening that stands alone again. */
  split(userId: string, keptId: string, mergeId?: string): Promise<{ keptId: string; otherId: string }> {
    return oneAtATime(`openings:${userId}`, async () => {
      const m: any = await this.db.jobMerges.findOne({ userId, keptId, undoneAt: null, ...(mergeId ? { _id: mergeId } : {}) }).sort({ createdAt: -1 }).lean();
      if (!m) throw new NotFoundException('There is nothing to take apart.');
      if (await this.db.jobMerges.exists({ userId, undoneAt: null, otherId: m.keptId })) throw new ConflictException('This opening was joined with another one after that. Take that apart first.');
      const kept: any = await this.one(userId, keptId);
      const set = Object.fromEntries(Object.entries(m.after ?? {}).filter(([k, v]) => eq(kept[k], v)).map(([k]) => [k, m.before?.[k] ?? null]));
      const gone = new Set((m.sources ?? []).map((s: any) => `${s.source}|${s.externalId ?? ''}|${s.url ?? ''}`));
      const left = (kept.sources ?? []).filter((s: any) => !gone.has(`${s.source}|${s.externalId ?? ''}|${s.url ?? ''}`));
      await this.db.jobs.updateOne({ _id: kept._id }, { $set: { ...set, sources: left } });
      let otherId = m.otherId ? String(m.otherId) : '';
      if (m.otherId) {
        const { hidden, ...moved } = m.moved ?? {};
        await this.db.jobs.updateOne({ _id: m.otherId, userId }, { $set: { hidden: !!hidden }, $unset: { mergedInto: 1 } });
        await this.relink(userId, moved, m.keptId, m.otherId);
        if (moved.recruiters?.length) await this.db.recruiters.updateMany({ userId, _id: { $in: moved.recruiters } }, { $pull: { jobIds: m.keptId } });
      } else {
        const rec: any = await this.db.records.findOne({ _id: m.recordId, userId }).lean();
        if (!rec) throw new NotFoundException('The post is no longer there.');
        const r = readingOf(rec);
        const o = r.openings.find((x) => x.key === m.moved?.key) ?? r.openings[0];
        if (!o?.title) throw new BadRequestException('The post has no role to make an opening from.');
        otherId = await this.create(userId, rec, r, o);
        // The post may hold another role that is still joined.
        if (!(await this.db.jobMerges.exists({ userId, keptId: m.keptId, recordId: m.recordId, undoneAt: null, _id: { $ne: m._id } }))) await this.db.records.updateOne({ _id: rec._id }, { $pull: { jobIds: m.keptId } });
      }
      await this.db.jobMerges.updateOne({ _id: m._id }, { $set: { undoneAt: new Date() } });
      // Not offered or joined by rule again.
      await this.db.jobs.updateOne({ _id: m.keptId, userId }, { $addToSet: { apartFrom: otherId } });
      await this.audit.log({ userId, action: 'job.split', entity: 'job', entityId: keptId, meta: { other: otherId } });
      return { keptId, otherId };
    });
  }

  async apart(userId: string, id: string, otherId: string) {
    await Promise.all([this.one(userId, id), this.one(userId, otherId)]);
    await this.db.jobs.updateOne({ _id: id, userId }, { $addToSet: { apartFrom: otherId }, $pull: { maybeSame: { jobId: otherId } } });
    await this.db.jobs.updateOne({ _id: otherId, userId }, { $pull: { maybeSame: { jobId: id } } });
    return { ok: true };
  }

  /** Every place where this opening was seen, with its own text, and what was joined into it. */
  async sources(userId: string, id: string) {
    const job = await this.one(userId, id);
    const [records, merges, maybe] = await Promise.all([
      this.db.records.find({ userId, jobIds: job._id }).select('-reading -edits -found').sort({ capturedAt: 1 }).limit(100).lean() as Promise<any[]>,
      this.db.jobMerges.find({ userId, keptId: job._id, undoneAt: null }).sort({ createdAt: -1 }).limit(50).lean() as Promise<any[]>,
      this.db.jobs.find({ userId, _id: { $in: (job.maybeSame ?? []).map((x: any) => x.jobId) }, mergedInto: null, hidden: { $ne: true } }).select('title company location sourceLabel url status postedAt firstSeenAt').lean() as Promise<any[]>,
    ]);
    const others: any[] = await this.db.jobs.find({ userId, _id: { $in: merges.map((m) => m.otherId).filter(Boolean) } }).select('source sourceLabel url description postedAt firstSeenAt origin').lean();
    const known = new Set(records.map((r) => String(r._id)));
    const list = [
      ...records.map((r) => ({ id: String(r._id), kind: r.channel === 'source' && !r.authorName ? 'listing' : 'post', label: r.sourceLabel ?? (r.platform ? `${platformLabel(r.platform)} post` : 'Pasted post'), url: r.url ?? null, author: r.authorName ?? null, authorUrl: r.authorUrl ?? null, at: r.postedAt ?? null, seenAt: r.capturedAt ?? null, text: r.textRemovedAt ? null : r.text, reason: r.reason ?? null })),
      ...(records.some((r) => r.text === job.description) ? [] : [{ id: String(job._id), kind: job.origin, label: job.sourceLabel ?? job.source, url: job.url ?? null, author: job.authorName ?? null, authorUrl: job.authorUrl ?? null, at: job.postedAt ?? null, seenAt: job.firstSeenAt ?? null, text: job.description ?? '', reason: null }]),
      ...others.filter((o) => o.origin !== 'post').map((o) => ({ id: String(o._id), kind: 'listing', label: o.sourceLabel ?? o.source, url: o.url ?? null, author: null, authorUrl: null, at: o.postedAt ?? null, seenAt: o.firstSeenAt ?? null, text: o.description ?? '', reason: null })),
    ];
    const urls = new Set(list.map((x) => x.url));
    const seen = (job.sources ?? []).filter((s: any) => !known.has(String(s.externalId)) && s.url && !urls.has(s.url)).map((s: any) => ({ id: `${s.source}:${s.externalId ?? s.url}`, kind: 'listing', label: s.source, url: s.url, author: null, authorUrl: null, at: null, seenAt: s.firstSeenAt ?? null, text: null, reason: null }));
    const by = new Map((job.maybeSame ?? []).map((x: any) => [String(x.jobId), x]));
    return {
      sources: [...list, ...seen],
      joined: merges.map((m) => ({ mergeId: String(m._id), title: m.otherTitle ?? null, relation: m.relation, why: m.why ?? [], by: m.by, at: m.createdAt })),
      maybeSame: maybe.map((x) => ({ ...x, _id: String(x._id), relation: (by.get(String(x._id)) as any)?.relation ?? 'similar', why: (by.get(String(x._id)) as any)?.why ?? [], ai: (by.get(String(x._id)) as any)?.ai ?? null })),
      timesPosted: job.timesPosted ?? 1, repostedAt: job.repostedAt ?? null,
    };
  }

  // ---------- the evening round ----------

  /** Looks at what came in lately: joins what is surely the same, offers what may be, ages old posts. */
  async round(userId: string, now = new Date(), days = 2, only?: string[]) {
    return agentStep('lifecycle', 'lifecycle.round', async () => {
      const out = { joined: 0, offered: 0, closed: 0, checked: 0 };
      const missing: any[] = only ? [] : await this.db.jobs.find({ userId, mergedInto: null, trust: null, status: { $nin: ['expired', 'closed'] } }).select('title company description contactEmail contactLink applyUrl salary origin authorName authorType trust').limit(3000).lean();
      for (const j of missing) {
        const trust = await this.trust(userId, await this.withHash(userId, j));
        await this.db.jobs.updateOne({ _id: j._id }, { $set: { trust, riskLevel: trust.level } }, { timestamps: false });
      }
      const fresh: any[] = await this.db.jobs.find({ userId, mergedInto: null, hidden: { $ne: true }, ...(only ? { _id: { $in: only } } : { createdAt: { $gte: new Date(+now - days * DAY) } }) }).select(LIKE).sort({ createdAt: 1 }).limit(1000).lean();
      const gone = new Set<string>();
      for (const j of fresh) {
        const id = String(j._id);
        if (gone.has(id)) continue;
        out.checked++;
        const skip = [id, ...(j.apartFrom ?? []).map(String), ...((await this.db.jobs.distinct('_id', { userId, apartFrom: j._id })) as unknown[]).map(String), ...gone];
        const hit = await this.find(userId, this.like(j), skip);
        if (!hit) continue;
        const other: any = await this.db.jobs.findOne({ _id: hit.id, userId }).select('origin firstSeenAt hidden').lean();
        const [a, b] = await Promise.all([this.db.applications.exists({ userId, jobId: j._id, deletedAt: null }), this.db.applications.exists({ userId, jobId: hit.id, deletedAt: null })]);
        // Two formal listings are joined by rule only when they are scanned. Here you decide about them.
        if (hit.sure && !other.hidden && !(a && b) && (j.origin === 'post' || other.origin === 'post')) {
          const keepNew = !!a || (!b && j.origin !== 'post' && other.origin === 'post');
          await this.join(userId, keepNew ? id : hit.id, keepNew ? hit.id : id, { relation: hit.relation, why: hit.why, by: 'rule' });
          gone.add(keepNew ? hit.id : id);
          out.joined++;
        } else if (!other.hidden && (await this.offer(userId, id, hit))) out.offered++;
      }
      if (only) return out;
      // A post has no list that says whether it is still there. After a month it may be over, after three it is taken as over.
      const posts = { userId, origin: 'post', mergedInto: null };
      const age = (n: number) => ({ $or: [{ repostedAt: { $lt: new Date(+now - n * DAY) } }, { repostedAt: null, postedAt: { $lt: new Date(+now - n * DAY) } }, { repostedAt: null, postedAt: null, firstSeenAt: { $lt: new Date(+now - n * DAY) } }] });
      await this.db.jobs.updateMany({ ...posts, status: { $in: ['active', 'unverified'] }, ...age(30) }, { $set: { status: 'possibly_active' } });
      out.closed = (await this.db.jobs.updateMany({ ...posts, status: 'possibly_active', saved: { $ne: true }, ...age(90) }, { $set: { status: 'expired' } })).modifiedCount;
      return out;
    }, 'prepare');
  }

  async offer(userId: string, id: string, hit: { id: string; relation: Relation; why: string[] }): Promise<boolean> {
    const r = await this.db.jobs.updateOne({ _id: id, userId, 'maybeSame.jobId': { $ne: hit.id }, apartFrom: { $ne: hit.id } }, { $push: { maybeSame: { jobId: hit.id, relation: hit.relation, why: hit.why } } });
    return !!r.modifiedCount;
  }
}

