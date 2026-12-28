import { OnApplicationBootstrap, BadRequestException, Body, ConflictException, Controller, Delete, Get, Injectable, Logger, Module, NotFoundException, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { createHash } from 'node:crypto';
import {
  JOB_STATUSES,
  OPPORTUNITY_KINDS,
  canonicalizeUrl,
  classifyLocation,
  cleanLocationPreferences,
  locationPreferencesSchema,
  tierLabels,
  COUNTRY_PRESETS,
  CAREER_FIELDS,
  type LocationPreferences,
  looksLikeStartup,
  migrateTierV1,
  LOCATION_MODEL_VERSION,
  DEFAULT_LOCATION_TIERS,
  detectEmploymentType,
  extractRequirements,
  extractSalary,
  canonicalSkill,
  fixEncoding,
  hiringPostSchema as hiringPostInputSchema,
  jobFingerprint,
  jobImportSchema,
  jobQuerySchema,
  normalizeCompany,
  sameVacancy,
  LANES,
  laneFilter,
  laneOf,
  leaveOut,
  NO_SCAN_RULES,
  type Lane,
  type ScanRules,
  stripHtml,
  type JobImportInput,
  type JobQuery,
  wordingFlags,
  budgetIn,
  durationIn,
  mentions,
  LISTED_KINDS,
  emptyOpening,
  payText,
  kindOfWork,
  placeLine,
  platformOf,
  annualPay,
  JOB_ORIGINS,
  webAddress,
} from '@careeros/shared';
import { detectInjection } from '@careeros/ai';
import { afterReading, applyCorrections, correctionSchema, sameSpot, takeBack, undoSchema, type Correction, type CorrectionInput } from './corrections';
import { LifecycleService } from './lifecycle';
import { PostReader, postInstructions } from './post-reader';
import { ProfileModule, ProfileService } from '../profile/profile';
import { z } from 'zod';
import { AgentTask } from '../../common/agent-run';
import { dropJobs, usedJobs } from './remove';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, escapeRegex, oid, paged, toDate, TokenScope } from '../../common/common';
import { NO_FETCH_HOSTS, fetchPublic, isPublicHost, robotsDisallows } from '../../common/public-fetch';
import { config } from '../../config';
import { DbService } from '../../database/database.module';
import { AuditService } from '../../database/audit.service';
import { AiModule, AiService } from '../ai/ai';
import { MatchingModule, MatchingService } from '../matching/matching';
import { applyEmailFrom, type RawJob } from '@careeros/integrations';

export interface IngestResult {
  /** Jobs whose description changed (re-matched); unchanged jobs are not re-scored. */
  changedIds?: string[];
  fetched: number;
  created: number;
  updated: number;
  duplicates: number;
  skipped: number;
  /** New listings left out by the user's own scan rules. */
  filtered: number;
  createdIds: string[];
  /** Openings that were there already. */
  sameIds?: string[];
}

/** An application in one of these states has been sent. */
const SENT = ['applied', 'assessment', 'interview', 'offer', 'rejected', 'withdrawn'];
const MAX_SAVED_SEARCHES = 20;
/** The filters a saved search may hold, as they stand in the address of the page. */
const leadQuery = z.object({ view: z.enum(['all', 'budget', 'home', 'contacted', 'hidden']).default('all'), sort: z.enum(['newest', 'score']).default('newest'), page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(50).default(20), open: z.string().regex(/^[a-f0-9]{24}$/).optional() });
const savedParams = z.partialRecord(z.enum(['origin', 'author', 'platform', 'title', 'company', 'recruiter', 'skills', 'place', 'payMin', 'payMax', 'payCurrency', 'minYears', 'hasContact', 'hasLink', 'risk', 'verified', 'over', 'kind', 'lane', 'q', 'source', 'postedWithinDays', 'maxYears', 'minScore', 'hideApplied', 'workMode', 'employmentType', 'saved', 'startup', 'fresh', 'sort']), z.union([z.string().max(200), z.number(), z.boolean()]).transform(String));

@Injectable()
export class JobsService {
  private readonly logger = new Logger('Jobs');
  constructor(
    private readonly db: DbService,
    private readonly ai: AiService,
    private readonly matching: MatchingService,
    private readonly audit: AuditService,
    private readonly profile: ProfileService,
    private readonly reader: PostReader,
    private readonly life: LifecycleService,
  ) {}

  /** Normalise one raw job into the common schema, classified with the user's location preferences. */
  normalize(input: RawJob, source: string, sourceLabel: string, now = new Date(), prefs?: LocationPreferences) {
    const raw = { ...input, url: webAddress(input.url), applyUrl: webAddress(input.applyUrl), title: fixEncoding(input.title), description: input.description && fixEncoding(input.description), company: input.company && fixEncoding(input.company) };
    const description = stripHtml(raw.description ?? '').slice(0, 50000);
    const title = stripHtml(raw.title).slice(0, 300);
    const requirements = extractRequirements(title, description, raw.company);
    const employmentType = raw.kind === 'freelance' ? 'freelance' : raw.kind === 'contract' ? 'contract' : detectEmploymentType(`${raw.employmentType ?? ''} ${title} ${description.slice(0, 1500)}`);
    // Where it was announced and what kind of work it is are two things.
    const kind = (raw.kind === 'hiring_post' ? null : raw.kind) ?? (employmentType === 'freelance' ? 'freelance' : employmentType === 'contract' ? 'contract' : 'job');
    // Some feeds put markup in location/company (seen: "Remote (HQ </strong> Remote - India)").
    const rawLocation = raw.location ? stripHtml(raw.location).slice(0, 300) || null : null;
    const loc = classifyLocation({ location: rawLocation, remote: raw.remote, country: raw.country, description, kind }, prefs);
    const ageDays = raw.postedAt ? (now.getTime() - raw.postedAt.getTime()) / 86400_000 : null;
    return {
      kind,
      origin: (raw.kind === 'hiring_post' ? 'post' : 'listing') as 'post' | 'listing',
      platform: platformOf(raw.url),
      source,
      sourceLabel,
      externalId: raw.externalId ?? null,
      url: raw.url ?? null,
      applyUrl: raw.applyUrl ?? null,
      canonicalUrl: canonicalizeUrl(raw.url),
      title,
      company: raw.company?.trim() || null,
      companyNorm: normalizeCompany(raw.company),
      location: rawLocation,
      locationTier: loc.tier,
      city: loc.city,
      country: raw.country ?? null,
      workMode: loc.workMode,
      indiaEligible: loc.indiaEligible,
      relocation: loc.relocation,
      startup: looksLikeStartup(`${title}\n${description}`, source),
      description,
      descriptionHash: createHash('sha1').update(description).digest('hex'),
      employmentType,
      salaryText: raw.salaryText ?? null,
      salary: extractSalary(`${raw.salaryText ?? ''}\n${description.slice(0, 6000)}`),
      tags: (raw.tags ?? []).slice(0, 30),
      postedAt: raw.postedAt,
      expiresAt: raw.expiresAt ?? null,
      // Status from evidence only: a feed listing seen now is "active" if recent, else "possibly_active".
      status: (raw.postedAt == null ? 'possibly_active' : ageDays! > 45 ? 'possibly_active' : 'active') as (typeof JOB_STATUSES)[number],
      fingerprint: jobFingerprint({ title, company: raw.company, location: rawLocation }),
      requirements,
      authorName: raw.authorName ?? null,
      budget: raw.budget ?? null,
      injectionWarnings: detectInjection(description),
      wordingWarnings: wordingFlags(description).map((f) => f.key),
    };
  }

  async ingest(userId: string, raws: RawJob[], source: string, sourceLabel: string, rules: ScanRules = NO_SCAN_RULES, opts: { short?: boolean; platform?: string } = {}): Promise<IngestResult> {
    const now = new Date();
    const res: IngestResult = { fetched: raws.length, created: 0, updated: 0, duplicates: 0, skipped: 0, filtered: 0, createdIds: [] };
    const seenBatch = new Set<string>();
    const prefs = await this.profile.locationPrefs(userId);
    for (const raw of raws) {
      if (!raw.title || (!raw.url && !raw.description)) {
        res.skipped++;
        continue;
      }
      const n = this.normalize(raw, source, sourceLabel, now, prefs);
      const batchKey = n.externalId ? `${source}:${n.externalId}` : (n.canonicalUrl ?? n.fingerprint);
      if (seenBatch.has(batchKey)) {
        res.duplicates++;
        continue;
      }
      seenBatch.add(batchKey);
      const link = { source, externalId: n.externalId, url: n.url, firstSeenAt: now, lastSeenAt: now };

      // 1. same source + external id
      let existing: any = n.externalId ? await this.db.jobs.findOne({ userId, source, externalId: n.externalId }) : null;
      let reason = existing ? 'source_id' : null;
      // 2. canonical URL
      if (!existing && n.canonicalUrl) {
        existing = await this.db.jobs.findOne({ userId, canonicalUrl: n.canonicalUrl });
        reason = existing ? 'canonical_url' : null;
      }
      // 3. company + title + location + near-identical description (never title alone)
      if (!existing && n.companyNorm) {
        const candidates: any[] = await this.db.jobs.find({ userId, fingerprint: n.fingerprint }).limit(10);
        existing = candidates.find((c) => sameVacancy({ source: c.source, title: c.title, company: c.company, location: c.location, description: c.description }, { source, title: n.title, company: n.company, location: n.location, description: n.description }) === 'content') ?? null;
        reason = existing ? 'content' : null;
      }
      // An opening that was joined with another one lives on in that one.
      if (existing?.mergedInto) existing = (await this.db.jobs.findOne({ _id: existing.mergedInto, userId })) ?? existing;
      if (existing) {
        (res.sameIds ??= []).push(String(existing._id));
        const sources: any[] = existing.sources ?? [];
        const s = sources.find((x) => x.source === source && (x.externalId ?? null) === (n.externalId ?? null));
        if (s) s.lastSeenAt = now;
        else sources.push(link);
        const set: Record<string, unknown> = { sources, lastSeenAt: now };
        // A feed re-sighting refreshes status; a manual re-import never upgrades an unverified listing.
        if (!source.startsWith('manual') && !existing.importedManually && (existing.status === 'possibly_active' || existing.status === 'unverified')) set.status = n.status;
        if (existing.textRemovedAt) Object.assign(set, { textRemovedAt: null, status: n.status });
        const changed = reason === 'source_id' && n.descriptionHash !== existing.descriptionHash && !opts.short;
        // An alert named it with a line or two. Now the listing itself is here.
        const fuller = !opts.short && existing.facts && existing.origin !== 'post' && n.description.length > (existing.description ?? '').length;
        // The words of every place are kept: another site's text, or the text before a change.
        if (changed || fuller) await this.keepText(userId, existing, existing.source, existing.sourceLabel, existing.url, existing.description, 'Text before a change');
        else if (!s && n.descriptionHash !== existing.descriptionHash) await this.keepText(userId, existing, source, sourceLabel, n.url, n.description, 'The same opening in another place');
        if (fuller) Object.assign(set, { facts: null, salary: n.salary, salaryText: n.salaryText ?? existing.salaryText });
        if (changed || fuller) Object.assign(set, { description: n.description, descriptionHash: n.descriptionHash, requirements: n.requirements, wordingWarnings: n.wordingWarnings, aiRead: null });
        if ((changed || fuller) && existing.corrections?.length) { const c = afterReading(existing.toObject(), set, existing.corrections, prefs); Object.assign(set, c.set, { corrections: c.corrections }); }
        await this.db.jobs.updateOne({ _id: existing._id }, { $set: set });
        if (reason === 'source_id') res.updated++;
        else res.duplicates++;
        // Re-match only when the description really changed.
        if (changed || fuller) (res.changedIds ??= []).push(String(existing._id));
        continue;
      }
      if (leaveOut({ title: n.title, description: n.description, minYears: n.requirements.minYears, postedAt: n.postedAt }, rules, now)) {
        res.filtered++;
        continue;
      }
      try {
        const trust = await this.life.trust(userId, n);
        const doc = await this.db.jobs.create({ userId, ...n, ...(opts.platform ? { platform: opts.platform } : {}), ...(opts.short ? { facts: this.shortFacts(raw, n) } : {}), trust, riskLevel: trust.level, sources: [link], firstSeenAt: now, lastSeenAt: now, lastVerifiedAt: now });
        res.created++;
        res.createdIds.push(String(doc._id));
      } catch (e) {
        if ((e as { code?: number }).code === 11000) res.duplicates++;
        else throw e;
      }
    }
    return res;
  }

  /** What one line of an alert says. The match counts only this, so it does not look more certain than it is. */
  private shortFacts(raw: RawJob, n: ReturnType<JobsService['normalize']>) {
    const fact = <T>(value: T, quote: string) => ({ value, quote, sure: 'high' as const, by: 'rules' as const });
    return { ...emptyOpening(), title: fact(n.title, n.title), seniority: n.requirements.seniority, company: n.company ? fact(n.company, n.company) : null, places: n.location ? fact([n.location], n.location) : null, work: n.workMode === 'remote' || n.workMode === 'hybrid' ? fact(n.workMode, n.location ?? '') : null, pay: n.salary && raw.salaryText ? fact(n.salary, raw.salaryText) : null };
  }

  private async keepText(userId: string, job: any, source: string, sourceLabel: string, url: string | null, text: string | null, reason: string) {
    if (!text) return;
    const textHash = createHash('sha1').update(text).digest('hex');
    if (await this.db.records.exists({ userId, jobIds: job._id, textHash })) return;
    await this.db.records.create({ userId, platform: platformOf(url), channel: 'source', source, sourceLabel, url, text, textHash, postedAt: job.postedAt ?? null, capturedAt: new Date(), state: 'listed', reason, jobIds: [job._id], decidedAt: new Date(), decidedBy: 'rule' });
  }

  /** The cards of these openings, as the list shows them. Hidden ones are left out. */
  async byIds(userId: string, ids: string[]): Promise<any[]> {
    return ids.length ? (await this.list(userId, jobQuerySchema.parse({ over: 'with', limit: 50 }), ids.slice(0, 50))).items : [];
  }

  async list(userId: string, q: JobQuery, only?: string[]) {
    const filter: Record<string, unknown> = { userId: oid(userId), hidden: { $ne: true } };
    const all: object[] = only ? [{ _id: { $in: only.map(oid) } }] : [];
    if (q.tier !== undefined) filter.locationTier = q.tier;
    if (q.kind) filter.kind = q.kind;
    if (q.kinds) filter.kind = { $in: q.kinds.split(',').filter((k) => (OPPORTUNITY_KINDS as readonly string[]).includes(k)) };
    if (q.status) filter.status = q.status;
    else if (q.over === 'only') filter.status = { $in: ['expired', 'closed'] };
    else if (q.over !== 'with') filter.status = { $nin: ['expired', 'closed'] };
    if (q.source) filter.source = q.source;
    if (q.workMode) filter.workMode = q.workMode;
    if (q.employmentType) filter.employmentType = q.employmentType;
    if (q.saved) filter.saved = true;
    if (q.startup) filter.startup = true;
    if (q.postedWithinDays) {
      const since = new Date(Date.now() - q.postedWithinDays * 86400_000);
      all.push({ $or: [{ postedAt: { $gte: since } }, { postedAt: null, firstSeenAt: { $gte: since } }] });
    }
    if (q.fresh) filter.createdAt = { $gte: new Date(Date.now() - 86400_000) };
    if (q.maxYears !== undefined) all.push({ $or: [{ 'requirements.minYears': null }, { 'requirements.minYears': { $lte: q.maxYears } }] });
    if (q.minYears !== undefined) all.push({ 'requirements.minYears': { $gte: q.minYears } });
    if (q.platform) filter.platform = q.platform;
    const has = (s: string) => new RegExp(escapeRegex(s), 'i');
    if (q.title) all.push({ title: has(q.title) });
    if (q.company) all.push({ company: has(q.company) });
    if (q.place) all.push({ $or: [{ location: has(q.place) }, { city: has(q.place) }] });
    if (q.author) filter.authorType = q.author === 'recruiters' ? { $in: ['hr', 'recruiter', 'agency'] } : q.author;
    if (q.recruiter) all.push({ $or: [{ authorName: has(q.recruiter) }, { _id: { $in: (await this.db.recruiters.distinct('jobIds', { userId, deletedAt: null, name: has(q.recruiter) })) as unknown[] } }] });
    for (const s of (q.skills ?? '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 10)) {
      const name = canonicalSkill(s) ?? s;
      const rx = new RegExp(`^${escapeRegex(name)}$`, 'i');
      all.push({ $or: [{ 'requirements.requiredSkills': rx }, { 'requirements.preferredSkills': rx }] });
    }
    if (q.hasContact) all.push({ $or: [{ contactEmail: { $nin: [null, ''] } }, { contactPhone: { $nin: [null, ''] } }, { contact: { $nin: [null, ''] } }, { 'contactWays.0': { $exists: true } }] });
    if (q.hasLink) all.push({ $or: [{ contactLink: { $nin: [null, ''] } }, { applyUrl: { $nin: [null, ''] } }] });
    if (q.risk) filter.riskLevel = q.risk === 'ask' ? { $in: ['suspicious', 'high'] } : q.risk;
    if (q.verified !== undefined) all.push({ 'trust.own.verdict': q.verified ? 'real' : { $ne: 'real' } });
    if (q.payMin !== undefined || q.payMax !== undefined) {
      const rows: any[] = await this.db.jobs.find({ userId, hidden: { $ne: true }, 'salary.currency': q.payCurrency ?? 'INR' }).select('salary').lean();
      const fits = rows.filter((r) => { const y = annualPay(r.salary); const [lo, hi] = [y?.min ?? y?.max, y?.max ?? y?.min]; return lo != null && hi != null && (q.payMin === undefined || hi >= q.payMin) && (q.payMax === undefined || lo <= q.payMax); });
      all.push({ _id: { $in: fits.map((r) => r._id) } });
    }
    if (q.hideApplied) all.push({ _id: { $nin: await this.db.applications.distinct('jobId', { userId, deletedAt: null, jobId: { $ne: null }, status: { $in: SENT } }) } });
    if (q.q) {
      const rx = new RegExp(escapeRegex(q.q), 'i');
      all.push({ $or: [{ title: rx }, { company: rx }, { tags: rx }, { description: rx }] });
    }
    const sortMap: Record<string, Record<string, 1 | -1>> = {
      score: { 'match.score': -1, postedAt: -1 },
      '-score': { 'match.score': -1, postedAt: -1 },
      posted: { postedAt: -1, firstSeenAt: -1 },
      '-postedAt': { postedAt: -1, firstSeenAt: -1 },
      discovered: { firstSeenAt: -1 },
      company: { company: 1 },
    };
    const sort = sortMap[q.sort ?? 'score'] ?? sortMap.score;
    // The match is joined first where it narrows the list, so the lanes can be counted under the same filters.
    const pipeline: any[] = [
      { $match: { ...filter, ...(all.length ? { $and: all } : {}) } },
      { $lookup: { from: 'job_matches', let: { jid: '$_id' }, pipeline: [{ $match: { $expr: { $eq: ['$jobId', '$$jid'] } } }, { $project: { score: 1, 'result.matchedSkills': 1, 'result.missingSkills': 1, 'result.known': 1 } }], as: 'match' } },
      { $unwind: { path: '$match', preserveNullAndEmptyArrays: true } },
    ];
    const anyScore = [...pipeline];
    // A post that says too little has no score. It is not a bad match, so it can stay in the list.
    if (q.minScore != null) pipeline.push({ $match: q.unscored ? { $or: [{ 'match.score': { $gte: q.minScore } }, { 'match.score': null }] } : { 'match.score': { $gte: q.minScore } } });
    const inLane = [...(q.lane ? [{ $match: laneFilter(q.lane) }] : []), ...(q.origin ? [{ $match: { origin: q.origin } }] : [])];
    const [items, count, lanes, whole] = await Promise.all([
      this.db.jobs.aggregate([...pipeline, ...inLane, { $sort: { ...sort, _id: -1 } }, { $skip: (q.page - 1) * q.limit }, { $limit: q.limit }, { $project: { description: { $substrCP: ['$description', 0, 400] }, title: 1, company: 1, location: 1, locationTier: 1, city: 1, workMode: 1, indiaEligible: 1, kind: 1, source: 1, sourceLabel: 1, sources: 1, url: 1, status: 1, postedAt: 1, firstSeenAt: 1, employmentType: 1, salaryText: 1, saved: 1, budget: 1, duration: 1, origin: 1, platform: 1, authorName: 1, authorUrl: 1, authorType: 1, contactEmail: 1, contactPhone: 1, contactLink: 1, applyUrl: 1, riskLevel: 1, 'trust.own': 1, timesPosted: 1, repostedAt: 1, maybeSame: { $size: { $ifNull: ['$maybeSame', []] } }, skills: { $slice: [{ $ifNull: ['$requirements.requiredSkills', []] }, 8] }, deadline: 1, tags: 1, match: 1, injectionWarnings: 1, wordingWarnings: 1, requirements: { minYears: '$requirements.minYears', maxYears: '$requirements.maxYears' } } }]),
      this.db.jobs.aggregate([...pipeline, ...inLane, { $count: 'n' }]),
      q.counts ? this.db.jobs.aggregate([...pipeline, { $group: { _id: { kind: '$kind', tier: '$locationTier', origin: '$origin' }, n: { $sum: 1 } } }]) : null,
      // What the lowest score leaves out, so that a count of 0 never looks like "nothing was found".
      q.counts && q.minScore ? this.db.jobs.aggregate([...anyScore, ...inLane, { $count: 'n' }]) : null,
    ]);
    const apps: any[] = items.length ? await this.db.applications.find({ userId, deletedAt: null, jobId: { $in: items.map((j: any) => j._id) } }).select('jobId status appliedAt').lean() : [];
    const appOf = new Map(apps.map((x) => [String(x.jobId), { id: String(x._id), status: x.status, appliedAt: x.appliedAt ?? null }]));
    const rows = (items as any[]).map((j) => ({ ...j, lane: laneOf(j), application: appOf.get(String(j._id)) ?? null }));
    // Each switch counts what the other one leaves.
    const groups = (lanes ?? []).map((r: any) => ({ lane: laneOf({ kind: r._id.kind, locationTier: r._id.tier }), origin: r._id.origin ?? 'listing', n: r.n as number }));
    const sum = (f: (g: (typeof groups)[number]) => boolean) => groups.filter(f).reduce((t, g) => t + g.n, 0);
    const counted = { lanes: Object.fromEntries(LANES.map((l) => [l, sum((g) => g.lane === l && (!q.origin || g.origin === q.origin))])), origins: Object.fromEntries(JOB_ORIGINS.map((o) => [o, sum((g) => g.origin === o && (!q.lane || g.lane === q.lane))])) };
    return { ...paged(rows, count[0]?.n ?? 0, q.page, q.limit), ...(lanes ? counted : {}), ...(whole ? { below: (whole[0]?.n ?? 0) - (count[0]?.n ?? 0) } : {}) };
  }

  async get(userId: string, id: string) {
    const job: any = await this.db.jobs.findOne({ _id: id, userId }).lean();
    if (!job) throw new NotFoundException('Job not found');
    const [match, applications, recruiters] = await Promise.all([
      this.db.matches.findOne({ userId, jobId: id }).lean(),
      this.db.applications.find({ userId, jobId: id, deletedAt: null }).select('status title company updatedAt').lean(),
      this.db.recruiters.find({ userId, jobIds: id, deletedAt: null }).select('name role company linkedinUrl email').lean(),
    ]);
    if (job.mergedInto) return { ...job, match, applications, recruiters, mergedInto: String(job.mergedInto) };
    return { ...job, match, applications, recruiters };
  }

  score(userId: string, ids: string[]) {
    return this.matching.matchJobs(userId, ids, { force: true });
  }

  async update(userId: string, id: string, patch: { saved?: boolean; hidden?: boolean; status?: string; notes?: string }) {
    const job = await this.db.jobs.findOneAndUpdate({ _id: id, userId }, { $set: patch }, { new: true }).lean();
    if (!job) throw new NotFoundException('Job not found');
    return job;
  }

  /** Deletes an opening for good. One that a record of yours refers to stays. */
  async deleteForGood(userId: string, id: string) {
    const job: any = await this.db.jobs.findOne({ _id: id, userId }).select('title source').lean();
    if (!job) throw new NotFoundException('Job not found');
    if ((await usedJobs(this.db, userId, [job._id])).size || (await this.db.jobs.exists({ userId, mergedInto: job._id }))) throw new ConflictException({ message: 'An application, a document, a contact or a joined opening of yours uses this one, so it stays. It is left out of your lists.', code: 'JOB_IN_USE' });
    await this.db.records.updateMany({ userId, jobIds: job._id }, { $pull: { jobIds: job._id } });
    await this.db.jobs.updateMany({ userId, 'maybeSame.jobId': job._id }, { $pull: { maybeSame: { jobId: job._id } } });
    await dropJobs(this.db, userId, [job._id]);
    return { ok: true };
  }

  /** You say that a detail is wrong. The text of the listing stays, and the match is worked out again. */
  async correct(userId: string, id: string, b: CorrectionInput) {
    return this.corrections(userId, id, (job, prefs) => {
      const list: Correction[] = job.corrections ?? [];
      const old = list.find((c) => sameSpot(c, b));
      const base = old ? takeBack(job, list, b, prefs) : { set: {}, corrections: list };
      const c: Correction = { field: b.field, ...(b.field === 'skill' ? { skill: b.skill } : {}), value: b.value, was: null, before: {}, at: new Date() };
      const has = { ...job, ...base.set };
      if (b.field === 'skill' && ![...(has.requirements?.requiredSkills ?? []), ...(has.requirements?.preferredSkills ?? [])].some((s: string) => s.toLowerCase() === b.skill.toLowerCase())) throw new BadRequestException('This opening does not list that skill');
      const r = applyCorrections(has, [c], prefs);
      return { set: { ...base.set, ...r.set }, corrections: [...base.corrections, ...r.corrections] };
    }, { field: b.field });
  }
  async uncorrect(userId: string, id: string, b: { field: string; skill?: string }) {
    return this.corrections(userId, id, (job, prefs) => {
      const list: Correction[] = job.corrections ?? [];
      if (!list.some((c) => sameSpot(c, b))) throw new NotFoundException('There is no such correction');
      return takeBack(job, list, b, prefs);
    }, { field: b.field, back: true });
  }
  private async corrections(userId: string, id: string, work: (job: any, prefs: LocationPreferences) => { set: Record<string, unknown>; corrections: Correction[] }, meta: Record<string, unknown>) {
    const job: any = await this.db.jobs.findOne({ _id: id, userId }).lean();
    if (!job) throw new NotFoundException('Job not found');
    if (job.origin === 'post' || job.facts?.title) throw new BadRequestException({ message: 'The details of a post are corrected in the hiring feed, next to its words.', code: 'IS_POST' });
    const r = work(job, await this.profile.locationPrefs(userId));
    await this.db.jobs.updateOne({ _id: job._id, userId }, { $set: { ...r.set, corrections: r.corrections } });
    await this.audit.log({ userId, action: 'job.correct', entity: 'job', entityId: id, meta });
    await this.score(userId, [id]);
    return { corrections: r.corrections.map(({ before: _, ...c }) => c) };
  }

  /** Save, unsave or hide several listings at once. */
  async bulk(userId: string, ids: string[], action: 'save' | 'unsave' | 'hide' | 'unhide') {
    const set = action === 'save' || action === 'unsave' ? { saved: action === 'save' } : { hidden: action === 'hide' };
    const r = await this.db.jobs.updateMany({ _id: { $in: ids }, userId }, { $set: set });
    return { changed: r.matchedCount };
  }

  // ---------- freelance leads ----------

  /** Hiring posts and projects, with what the post says and what you already did about it. */
  async leads(userId: string, q: z.infer<typeof leadQuery>) {
    const [rows, prefs] = await Promise.all([
      this.db.jobs.find({ userId, mergedInto: null, status: { $nin: ['expired', 'closed'] }, ...laneFilter('freelance') }).select('title company authorName location country city workMode kind source sourceLabel url contact description budget salaryText postedAt firstSeenAt status saved hidden requirements injectionWarnings wordingWarnings').sort({ postedAt: -1, firstSeenAt: -1 }).limit(500).lean() as Promise<any[]>,
      this.profile.locationPrefs(userId),
    ]);
    const ids = rows.map((r) => r._id);
    const [matches, messages, records] = await Promise.all([
      this.db.matches.find({ userId, jobId: { $in: ids } }).select('jobId score result.matchedSkills').lean() as Promise<any[]>,
      this.db.outreach.find({ userId, jobId: { $in: ids }, status: { $ne: 'discarded' } }).select('jobId messageType status sentAt').sort({ createdAt: -1 }).lean() as Promise<any[]>,
      this.db.freelance.find({ userId, jobId: { $in: ids } }).select('jobId status sentAt').lean() as Promise<any[]>,
    ]);
    const by = <T extends { jobId: unknown }>(xs: T[]) => new Map(xs.map((x) => [String(x.jobId), x]));
    const match = by(matches);
    const record = by(records);
    const homeTerms = [...prefs.homeCountry.terms, ...prefs.areas.flatMap((a) => a.terms)];
    // The same opening listed once per country is one lead. Hiding it hides every listing of it.
    const groups = new Map<string, any[]>();
    for (const r of rows) {
      const key = r.company ? `${r.company}|${r.title}|${!!r.hidden}`.toLowerCase() : String(r._id);
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    const all = [...groups.values()].map((same) => {
      const r = same[0];
      const id = String(r._id);
      const ids = same.map((x) => String(x._id));
      const mine = messages.filter((m) => ids.includes(String(m.jobId)));
      const rec: any = ids.map((x) => record.get(x)).find(Boolean);
      const text: string = r.description ?? '';
      const m: any = match.get(id);
      return {
        _id: id, ids, places: [...new Set(same.slice(1).map((x) => x.location).filter(Boolean))].slice(0, 12), title: r.title, company: r.company ?? null, authorName: r.authorName ?? null, location: r.location ?? null, workMode: r.workMode ?? null, kind: r.kind, source: r.source, sourceLabel: r.sourceLabel ?? r.source, url: r.url ?? null,
        email: applyEmailFrom(r)?.email ?? null, text: text.slice(0, 1200), more: text.length > 1200, budget: r.budget || r.salaryText || budgetIn(text), duration: durationIn(text), skills: (r.requirements?.requiredSkills ?? []).slice(0, 6), matched: m?.result?.matchedSkills ?? [],
        postedAt: r.postedAt ?? null, firstSeenAt: r.firstSeenAt, saved: !!r.saved, hidden: !!r.hidden, score: m?.score ?? null, warned: !!(r.injectionWarnings?.length || r.wordingWarnings?.length),
        home: [r.location, r.country].filter(Boolean).some((x: string) => homeTerms.some((t) => mentions(x, t))),
        contacted: mine.some((x) => ['sent', 'replied'].includes(x.status)) || (!!rec && !['discovered', 'interested', 'proposal_preparing', 'proposal_ready'].includes(rec.status)),
        drafts: Object.fromEntries((['lead_dm', 'post_comment'] as const).map((t) => [t, String(mine.find((x) => x.messageType === t && ['draft', 'approved'].includes(x.status))?._id ?? '') || null])),
        record: rec ? { id: String(rec._id), status: rec.status } : null,
      };
    });
    const open = all.filter((x) => !x.hidden);
    const views: Record<z.infer<typeof leadQuery>['view'], typeof all> = { all: open, budget: open.filter((x) => x.budget), home: open.filter((x) => x.home), contacted: open.filter((x) => x.contacted), hidden: all.filter((x) => x.hidden) };
    const list = q.sort === 'score' ? [...views[q.view]].sort((a, b) => (b.score ?? -1) - (a.score ?? -1)) : views[q.view];
    return { ...paged(list.slice((q.page - 1) * q.limit, q.page * q.limit), list.length, q.page, q.limit), counts: Object.fromEntries(Object.entries(views).map(([k, v]) => [k, v.length])), homeCountry: prefs.homeCountry.name, picked: q.open ? (all.find((x) => x.ids.includes(q.open!)) ?? null) : null };
  }

  // ---------- saved searches ----------

  /** Your saved searches, each with how many open listings were found since you last opened it. */
  async savedSearches(userId: string) {
    const rows: any[] = await this.db.savedSearches.find({ userId, research: null }).sort({ createdAt: 1 }).lean();
    return Promise.all(rows.map(async (r) => {
      const q = jobQuerySchema.parse({ ...r.params, page: 1, limit: 1 });
      const since = new Date(r.openedAt ?? r.createdAt);
      return { id: String(r._id), name: r.name, params: r.params ?? {}, fresh: await this.countSince(userId, q, since) };
    }));
  }

  private async countSince(userId: string, q: JobQuery, since: Date): Promise<number> {
    if (!(await this.db.jobs.exists({ userId, createdAt: { $gt: since } }))) return 0;
    const page = await this.list(userId, { ...q, page: 1, limit: 100, sort: 'discovered' });
    return (page.items as any[]).filter((j) => new Date(j.firstSeenAt) > since).length;
  }

  async saveSearch(userId: string, name: string, params: Record<string, unknown>) {
    const parsed = savedParams.safeParse(params);
    if (!parsed.success) throw new BadRequestException('This search has a filter CareerOS does not know.');
    if ((await this.db.savedSearches.countDocuments({ userId, name: { $ne: name }, research: null })) >= MAX_SAVED_SEARCHES) throw new BadRequestException(`You can keep ${MAX_SAVED_SEARCHES} searches. Delete one first.`);
    if (await this.db.savedSearches.exists({ userId, name, research: { $ne: null } })) throw new BadRequestException('A saved research has this name. Choose another one.');
    const r: any = await this.db.savedSearches.findOneAndUpdate({ userId, name }, { $set: { params: parsed.data, openedAt: new Date() } }, { upsert: true, new: true }).lean();
    return { id: String(r._id), name: r.name, params: r.params, fresh: 0 };
  }

  async openSearch(userId: string, id: string) {
    await this.db.savedSearches.updateOne({ _id: id, userId }, { $set: { openedAt: new Date() } });
    return { ok: true };
  }

  async removeSearch(userId: string, id: string) {
    await this.db.savedSearches.deleteOne({ _id: id, userId, research: null });
    return { ok: true };
  }

  /** Manual import (pasted description or confirmed URL import). */
  async importManual(userId: string, input: JobImportInput) {
    const raw: RawJob = {
      externalId: null,
      url: input.url || null,
      title: input.title,
      company: input.company ?? null,
      location: input.location ?? null,
      remote: input.remote ?? null,
      description: input.description,
      employmentType: input.employmentType ?? null,
      postedAt: toDate(input.postedAt),
      kind: input.kind,
      authorName: input.authorName ?? null,
      budget: input.budget ?? null,
    };
    const sourceKey = input.sourceName ? `manual:${input.sourceName.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 30)}` : 'manual';
    const r = await this.ingest(userId, [raw], sourceKey, input.sourceName ? `${input.sourceName} (manual)` : 'Manual import');
    const id = r.createdIds[0] ?? String((await this.db.jobs.findOne({ userId, $or: [{ canonicalUrl: canonicalizeUrl(input.url) ?? '__none__' }, { title: input.title, company: input.company ?? null }] }).sort({ updatedAt: -1 }).lean() as any)?._id ?? '');
    if (r.createdIds[0]) {
      // Manually imported listings are unverified until the user confirms they are open.
      await this.db.jobs.updateOne({ _id: id }, { $set: { status: 'unverified', importedManually: true, ...(input.kind === 'hiring_post' || input.authorName || input.contact ? { origin: 'post' } : {}), contact: input.contact ?? null, deadline: toDate(input.deadline), postedAt: toDate(input.postedAt) } });
      await this.matching.matchJobs(userId, [id], { force: true });
    }
    await this.audit.log({ userId, action: 'job.import', entity: 'job', entityId: id, meta: { duplicate: !r.createdIds[0], kind: input.kind } });
    return { id, created: !!r.createdIds[0], duplicate: !r.createdIds[0] };
  }

  /**
   * Fetch a public job page and read its schema.org JobPosting data. Refuses platforms that forbid
   * automated access and respects robots.txt. Returns a draft for the user to confirm.
   */
  async previewUrl(url: string) {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      throw new BadRequestException('Invalid URL');
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new BadRequestException('Only http(s) URLs');
    if (NO_FETCH_HOSTS.test(u.hostname)) {
      return { fetched: false, reason: `${u.hostname} does not allow automated access. Open the page, copy the job description, and paste it below.`, draft: { url, title: '', company: '', location: '', description: '' } };
    }
    if (!(await isPublicHost(u.hostname))) throw new BadRequestException('Private or local addresses are not allowed');
    const ua = config().HTTP_USER_AGENT;
    try {
      const robots = await fetch(`${u.origin}/robots.txt`, { headers: { 'user-agent': ua }, signal: AbortSignal.timeout(8000) });
      if (robots.ok && robotsDisallows(await robots.text(), u.pathname)) {
        return { fetched: false, reason: 'This site’s robots.txt disallows automated access to that page. Paste the description instead.', draft: { url, title: '', company: '', location: '', description: '' } };
      }
    } catch {
      /* no robots.txt reachable: proceed */
    }
    let html: string;
    try {
      const res = await fetchPublic(url, { 'user-agent': ua, accept: 'text/html' });
      if (!res.ok) return { fetched: false, reason: `The page returned HTTP ${res.status}. Paste the description instead.`, draft: { url, title: '', company: '', location: '', description: '' } };
      html = (await res.text()).slice(0, 2_000_000);
    } catch (e) {
      return { fetched: false, reason: `Could not fetch the page (${(e as Error).message}). Paste the description instead.`, draft: { url, title: '', company: '', location: '', description: '' } };
    }
    const posting = extractJobPosting(html);
    const title = posting?.title ?? stripHtml(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').slice(0, 200);
    return {
      fetched: true,
      structuredData: !!posting,
      reason: posting ? 'Read schema.org JobPosting data from the page.' : 'No structured job data found; the page text is shown. Please trim it to the job description.',
      draft: {
        url,
        title,
        company: posting?.company ?? '',
        location: posting?.location ?? '',
        description: posting?.description ?? stripHtml(html).slice(0, 8000),
        postedAt: posting?.datePosted ?? null,
        employmentType: posting?.employmentType ?? null,
        remote: posting?.remote ?? null,
      },
    };
  }

  /** The first opening of a post as a flat draft. Kept for tools that use this address; the Hiring feed shows every detail with its quote. */
  async parseHiringPost(userId: string, text: string, url?: string | null) {
    const { reading, readBy, providerId, warnings } = await this.reader.read(userId, text, { platform: platformOf(url) });
    const o = reading.openings[0];
    const p = reading.publisher;
    const how: Record<string, string> = { hour: 'hourly', day: 'daily', week: 'weekly', month: 'monthly', year: 'yearly' };
    const kind = o ? kindOfWork(o, reading.kind) : 'job';
    return {
      method: readBy === 'rules' ? ('heuristic' as const) : ('llm' as const),
      ...(providerId ? { providerId } : {}),
      warnings: [...warnings, ...postInstructions(text), ...((LISTED_KINDS as readonly string[]).includes(reading.kind) ? [] : [`This does not read like an open position: ${reading.reasons[0]?.why ?? reading.kind}`])],
      postKind: reading.kind,
      draft: {
        title: o?.title?.value ?? '', company: o?.company?.value ?? null, authorName: p.name?.value ?? null, description: text, skills: [...(o?.skills?.value ?? []), ...(o?.preferred?.value ?? [])], experience: o?.years?.quote || null,
        budget: payText(o?.pay), paymentType: o?.pay?.value.period ? how[o.pay.value.period]! : o?.pay && kind === 'freelance' ? 'fixed' : null, duration: o?.duration?.value ?? null, location: o ? placeLine(o) : null, remote: o?.work?.value === 'remote',
        deadline: o?.deadline?.value ?? null, contact: p.email?.value ?? p.phone?.value ?? p.link?.value ?? null, kind: kind === 'job' ? ('hiring_post' as const) : kind, url: url ?? null,
      },
    };
  }

  /** Location settings for the UI: the saved (or default) preferences, tier labels, presets and career fields. */
  async locationSettings(userId: string) {
    const prefs = await this.profile.locationPrefs(userId);
    const p: any = await this.profile.get(userId);
    return {
      preferences: prefs,
      saved: !!p.preferences?.locations,
      labels: tierLabels(prefs),
      presets: COUNTRY_PRESETS,
      careerFields: p.preferences?.careerFields ?? [],
      fieldChoices: CAREER_FIELDS.map((f) => ({ key: f.key, label: f.label })),
    };
  }

  /** Save location preferences (and optional career fields), then re-classify every stored job of this user. */
  async saveLocationSettings(userId: string, input: { locations: LocationPreferences; careerFields?: string[] }) {
    const prefs = cleanLocationPreferences(input.locations);
    if (!prefs.homeCountry.terms.length) throw new BadRequestException('Add at least the country name to your home country.');
    const set: Record<string, unknown> = { 'preferences.locations': prefs };
    if (input.careerFields) set['preferences.careerFields'] = input.careerFields.filter((k) => CAREER_FIELDS.some((f) => f.key === k));
    await this.db.profiles.updateOne({ userId }, { $set: set, $inc: { profileVersion: 1 } }, { upsert: true });
    const reclassified = await this.reclassifyAll(userId, prefs);
    await this.db.matches.updateMany({ userId }, { $set: { weightsHash: 'stale-location-prefs' } });
    await this.audit.log({ userId, action: 'profile.locations', meta: { areas: prefs.areas.map((a) => a.label), home: prefs.homeCountry.code, reclassified } });
    return { ...(await this.locationSettings(userId)), reclassified };
  }

  /** Re-classify stored jobs with the given preferences. Keeps an explicit remote flag from the source. */
  async reclassifyAll(userId: string, prefs: LocationPreferences) {
    let n = 0;
    const cursor = this.db.jobs.find({ userId }).select('location country description kind source title workMode facts.title aiRead.facts corrections').lean().cursor();
    for await (const j of cursor as AsyncIterable<any>) {
      const loc = classifyLocation({ location: j.location, country: j.country, description: j.facts?.title ? '' : j.description, kind: j.kind, remote: j.workMode === 'remote' ? true : null }, prefs);
      // What a post, or a model with a quote, says about it stays.
      const own = j.corrections?.some((c: any) => c.field === 'work' || c.field === 'place');
      if (own || j.facts?.title || (loc.workMode === 'unknown' && j.aiRead?.facts?.some((f: any) => f.field === 'work'))) loc.workMode = j.workMode;
      await this.db.jobs.updateOne({ _id: j._id }, { $set: { locationTier: loc.tier, workMode: loc.workMode, indiaEligible: loc.indiaEligible, city: loc.city, relocation: loc.relocation } });
      n++;
    }
    return n;
  }

  /** Mark stale listings. Never deletes: application history is preserved. */
  async expiryCheck(userId: string) {
    const now = Date.now();
    const r1 = await this.db.jobs.updateMany({ userId, status: { $in: ['active', 'possibly_active', 'unverified'] }, expiresAt: { $lt: new Date(now) } }, { $set: { status: 'expired' } });
    const r2 = await this.db.jobs.updateMany({ userId, status: 'active', importedManually: { $ne: true }, lastSeenAt: { $lt: new Date(now - 7 * 86400_000) } }, { $set: { status: 'possibly_active' } });
    const r3 = await this.db.jobs.updateMany({ userId, status: 'possibly_active', importedManually: { $ne: true }, lastSeenAt: { $lt: new Date(now - 30 * 86400_000) } }, { $set: { status: 'expired' } });
    const r4 = await this.db.jobs.updateMany({ userId, $or: [{ kind: 'freelance' }, { origin: 'post' }], deadline: { $lt: new Date(now) }, status: { $nin: ['expired', 'closed'] } }, { $set: { status: 'expired' } });
    return { expiredByDate: r1.modifiedCount, possiblyActive: r2.modifiedCount, expiredUnseen: r3.modifiedCount, expiredDeadline: r4.modifiedCount };
  }

  async stats(userId: string) {
    const uid = oid(userId);
    const [byTier, byKind, bySource, byStatus] = await Promise.all([
      this.db.jobs.aggregate([{ $match: { userId: uid, hidden: { $ne: true }, status: { $nin: ['expired', 'closed'] } } }, { $group: { _id: '$locationTier', count: { $sum: 1 } } }]),
      this.db.jobs.aggregate([{ $match: { userId: uid, hidden: { $ne: true }, status: { $nin: ['expired', 'closed'] } } }, { $group: { _id: '$kind', count: { $sum: 1 } } }]),
      this.db.jobs.aggregate([{ $match: { userId: uid } }, { $group: { _id: '$source', count: { $sum: 1 } } }, { $sort: { count: -1, _id: 1 } }]),
      this.db.jobs.aggregate([{ $match: { userId: uid } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    ]);
    const map = (rows: any[]) => Object.fromEntries(rows.map((r) => [String(r._id), r.count]));
    return { byTier: map(byTier), byKind: map(byKind), bySource: map(bySource), byStatus: map(byStatus) };
  }
}

export function extractJobPosting(html: string): { title: string; company: string | null; location: string | null; description: string; datePosted: string | null; employmentType: string | null; remote: boolean | null } | null {
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data = JSON.parse(m[1].trim());
      const list: any[] = Array.isArray(data) ? data : data['@graph'] ?? [data];
      const jp = list.find((x) => x && (x['@type'] === 'JobPosting' || (Array.isArray(x['@type']) && x['@type'].includes('JobPosting'))));
      if (!jp) continue;
      const addr = [].concat(jp.jobLocation ?? []).map((l: any) => [l?.address?.addressLocality, l?.address?.addressRegion, l?.address?.addressCountry?.name ?? l?.address?.addressCountry].filter(Boolean).join(', ')).filter(Boolean);
      return {
        title: stripHtml(jp.title ?? ''),
        company: jp.hiringOrganization?.name ?? null,
        location: addr.join(' / ') || (jp.jobLocationType === 'TELECOMMUTE' ? 'Remote' : null),
        description: stripHtml(jp.description ?? ''),
        datePosted: jp.datePosted ?? null,
        employmentType: Array.isArray(jp.employmentType) ? jp.employmentType[0] : (jp.employmentType ?? null),
        remote: jp.jobLocationType === 'TELECOMMUTE' ? true : null,
      };
    } catch {
      continue;
    }
  }
  return null;
}

const updateSchema = z.object({ saved: z.boolean().optional(), hidden: z.boolean().optional(), status: z.enum(JOB_STATUSES).optional() });
const bulkSchema = z.object({ ids: z.array(z.string().regex(/^[a-f0-9]{24}$/)).min(1).max(100), action: z.enum(['save', 'unsave', 'hide', 'unhide']) });
const savedSearchSchema = z.object({ name: z.string().trim().min(1).max(60), params: z.record(z.string(), z.unknown()) });
const objectId = z.string().regex(/^[a-f0-9]{24}$/);
const mergeSchema = z.object({ otherId: objectId, /** They are not the same: do not offer the pair again. */ apart: z.boolean().optional() });
const splitSchema = z.object({ mergeId: objectId.optional() });
const reportSchema = z.object({ verdict: z.enum(['suspicious', 'real']).nullable(), note: z.string().trim().max(1000).optional().nullable() });
const urlSchema = z.object({ url: z.string().url().max(2000) });
const locationSettingsSchema = z.object({ locations: locationPreferencesSchema, careerFields: z.array(z.string().max(40)).max(5).optional() });

@ApiTags('jobs')
@Controller('jobs')
export class JobsController {
  constructor(
    private readonly svc: JobsService,
    private readonly life: LifecycleService,
  ) {}
  @TokenScope('read')
  @Get()
  list(@CurrentUser() u: AuthUser, @Query(new ZodPipe(jobQuerySchema)) q: JobQuery) {
    return this.svc.list(u.id, q);
  }
  @TokenScope('read')
  @Get('stats')
  stats(@CurrentUser() u: AuthUser) {
    return this.svc.stats(u.id);
  }
  @Post('bulk')
  bulk(@CurrentUser() u: AuthUser, @Body(new ZodPipe(bulkSchema)) b: z.infer<typeof bulkSchema>) {
    return this.svc.bulk(u.id, b.ids, b.action);
  }
  @Get('leads')
  leads(@CurrentUser() u: AuthUser, @Query(new ZodPipe(leadQuery)) q: z.infer<typeof leadQuery>) {
    return this.svc.leads(u.id, q);
  }
  @Get('searches')
  searches(@CurrentUser() u: AuthUser) {
    return this.svc.savedSearches(u.id);
  }
  @Post('searches')
  saveSearch(@CurrentUser() u: AuthUser, @Body(new ZodPipe(savedSearchSchema)) b: z.infer<typeof savedSearchSchema>) {
    return this.svc.saveSearch(u.id, b.name, b.params);
  }
  @Post('searches/:id/open')
  openSearch(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.openSearch(u.id, id);
  }
  @Delete('searches/:id')
  removeSearch(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.removeSearch(u.id, id);
  }
  @TokenScope('prepare')
  @Post('import')
  import(@CurrentUser() u: AuthUser, @Body(new ZodPipe(jobImportSchema)) body: JobImportInput) {
    return this.svc.importManual(u.id, body);
  }
  @TokenScope('prepare')
  @Post('import-url/preview')
  preview(@Body(new ZodPipe(urlSchema)) body: z.infer<typeof urlSchema>) {
    return this.svc.previewUrl(body.url);
  }
  @AgentTask('job_intelligence', 'Read a hiring post')
  @Post('hiring-post/parse')
  parsePost(@CurrentUser() u: AuthUser, @Body(new ZodPipe(hiringPostInputSchema)) body: z.infer<typeof hiringPostInputSchema>) {
    return this.svc.parseHiringPost(u.id, body.text, body.url);
  }
  @TokenScope('read')
  @Get('location-settings')
  locationSettings(@CurrentUser() u: AuthUser) {
    return this.svc.locationSettings(u.id);
  }
  @Put('location-settings')
  saveLocationSettings(@CurrentUser() u: AuthUser, @Body(new ZodPipe(locationSettingsSchema)) body: z.infer<typeof locationSettingsSchema>) {
    return this.svc.saveLocationSettings(u.id, body);
  }
  @Post('expiry-check')
  expiry(@CurrentUser() u: AuthUser) {
    return this.svc.expiryCheck(u.id);
  }
  @TokenScope('read')
  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.get(u.id, id);
  }
  /** Every place where this opening was seen, with the original text, and what was joined into it. */
  @TokenScope('read')
  @Get(':id/sources')
  sources(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.life.sources(u.id, id);
  }
  @AgentTask('lifecycle', 'Join two openings')
  @Post(':id/merge')
  merge(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(mergeSchema)) b: z.infer<typeof mergeSchema>) {
    return b.apart ? this.life.apart(u.id, id, b.otherId) : this.life.join(u.id, id, b.otherId, { why: ['You said so'], by: 'you' });
  }
  @Post(':id/split')
  async split(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(splitSchema)) b: z.infer<typeof splitSchema>) {
    const r = await this.life.split(u.id, id, b.mergeId);
    await this.svc.score(u.id, [r.keptId, r.otherId]);
    return r;
  }
  /** Mark as suspicious, say that you checked it, or take that back. */
  @AgentTask('risk_check', 'Check an opening')
  @Post(':id/report')
  report(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(reportSchema)) b: z.infer<typeof reportSchema>) {
    return this.life.report(u.id, id, b);
  }
  /** A detail was read wrongly. */
  @Post(':id/correct')
  correct(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(correctionSchema)) b: CorrectionInput) {
    return this.svc.correct(u.id, id, b);
  }
  @Post(':id/correct/undo')
  uncorrect(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(undoSchema)) b: z.infer<typeof undoSchema>) {
    return this.svc.uncorrect(u.id, id, b);
  }
  @Patch(':id')
  update(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(updateSchema)) body: z.infer<typeof updateSchema>) {
    return this.svc.update(u.id, id, body);
  }
  @Delete(':id')
  hide(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Query('forever') forever?: string) {
    return forever === 'true' ? this.svc.deleteForGood(u.id, id) : this.svc.update(u.id, id, { hidden: true });
  }
}

/**
 * One-time migration to the v2 location model: remaps saved tier preferences (4<->5) and
 * re-classifies stored jobs. Idempotent per user (preferences.locationModelVersion).
 */
@Injectable()
export class LocationMigration implements OnApplicationBootstrap {
  private readonly logger = new Logger('LocationMigration');
  constructor(private readonly db: DbService) {}
  async onApplicationBootstrap() {
    try {
      const profiles: any[] = await this.db.profiles.find({ 'preferences.locationModelVersion': { $ne: LOCATION_MODEL_VERSION } }).select('userId preferences').lean();
      for (const p of profiles) {
        const old: number[] = p.preferences?.locationTiers ?? [];
        const fromV1 = !p.preferences?.locationModelVersion || p.preferences.locationModelVersion < 2;
        const isV1Default = old.length === 6 && [1, 2, 3, 4, 5, 6].every((t) => old.includes(t));
        const tiers = !fromV1 ? old : isV1Default ? [...DEFAULT_LOCATION_TIERS] : [...new Set(old.map(migrateTierV1))].sort((a, b) => a - b);
        let n = 0;
        const cursor = this.db.jobs.find({ userId: p.userId }).select('location country description kind source title workMode').lean().cursor();
        for await (const j of cursor as AsyncIterable<any>) {
          // Keep an explicit remote flag from the source; otherwise derive only from the text.
          const loc = classifyLocation({ location: j.location, country: j.country, description: j.description, kind: j.kind, remote: j.workMode === 'remote' ? true : null }, p.preferences?.locations ? cleanLocationPreferences(p.preferences.locations) : undefined);
          await this.db.jobs.updateOne({ _id: j._id }, { $set: { locationTier: loc.tier, workMode: loc.workMode, indiaEligible: loc.indiaEligible, city: loc.city, relocation: loc.relocation, startup: looksLikeStartup(`${j.title}\n${j.description ?? ''}`, j.source) } });
          n++;
        }
        await this.db.profiles.updateOne({ _id: p._id }, { $set: { 'preferences.locationTiers': tiers, 'preferences.locationModelVersion': LOCATION_MODEL_VERSION } });
        await this.db.matches.updateMany({ userId: p.userId }, { $set: { weightsHash: 'stale-location-v2' } });
        this.logger.log(`Migrated user ${p.userId}: ${n} jobs, tiers ${old.join(',')} -> ${tiers.join(',')}`);
      }
    } catch (e) {
      this.logger.error(`Location migration failed: ${(e as Error).message}`);
    }
  }
}

@Module({ imports: [AiModule, MatchingModule, ProfileModule], providers: [JobsService, PostReader, LifecycleService, LocationMigration], controllers: [JobsController], exports: [JobsService, PostReader, LifecycleService] })
export class JobsModule {}
