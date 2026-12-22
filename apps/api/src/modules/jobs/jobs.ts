import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { OnApplicationBootstrap, BadRequestException, Body, Controller, Delete, Get, Injectable, Logger, Module, NotFoundException, Param, Patch, Post, Put, Query } from '@nestjs/common';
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
  extractSkills,
  hiringPostSchema as hiringPostInputSchema,
  jobFingerprint,
  jobImportSchema,
  jobQuerySchema,
  normalizeCompany,
  sameVacancy,
  stripHtml,
  type JobImportInput,
  type JobQuery,
  wordingFlags,
} from '@careeros/shared';
import { detectInjection, hiringPostPrompt, hiringPostSchema } from '@careeros/ai';
import { ProfileModule, ProfileService } from '../profile/profile';
import { z } from 'zod';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, escapeRegex, oid, paged, toDate, TokenScope } from '../../common/common';
import { config } from '../../config';
import { DbService } from '../../database/database.module';
import { AuditService } from '../../database/audit.service';
import { AiModule, AiService } from '../ai/ai';
import { MatchingModule, MatchingService } from '../matching/matching';
import type { RawJob } from '@careeros/integrations';

/** Hosts whose pages CareerOS will not fetch (login walls / ToS forbid automated access). */
export const NO_FETCH_HOSTS = /(^|\.)(linkedin\.com|indeed\.(com|co\.in)|naukri\.com|glassdoor\.(com|co\.in)|foundit\.in|monsterindia\.com|instahyre\.com|cutshort\.io|hirist\.(tech|com)|internshala\.com|wellfound\.com|angel\.co|upwork\.com|fiverr\.com|freelancer\.com)$/i;

export interface IngestResult {
  /** Jobs whose description changed (re-matched); unchanged jobs are not re-scored. */
  changedIds?: string[];
  fetched: number;
  created: number;
  updated: number;
  duplicates: number;
  skipped: number;
  createdIds: string[];
}

const PRIVATE_V4 = [/^0\./, /^10\./, /^127\./, /^169\.254\./, /^172\.(1[6-9]|2\d|3[01])\./, /^192\.168\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, /^(22[4-9]|2[3-5]\d)\./];
function isPrivateIp(ip: string): boolean {
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  if (isIP(ip) === 4) return PRIVATE_V4.some((r) => r.test(ip));
  const v6 = ip.toLowerCase();
  return v6 === '::' || v6 === '::1' || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6) || v6.startsWith('ff');
}

/** SSRF guard: the host must resolve only to public addresses. */
export async function isPublicHost(hostname: string): Promise<boolean> {
  const h = hostname.replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local')) return false;
  if (isIP(h)) return !isPrivateIp(h);
  try {
    const addrs = await lookup(h, { all: true, verbatim: true });
    return addrs.length > 0 && addrs.every((a) => !isPrivateIp(a.address));
  } catch {
    return false;
  }
}

/** fetch() that re-checks every redirect hop against the SSRF guard (max 4 hops). */
async function fetchPublic(url: string, headers: Record<string, string>): Promise<Response> {
  let current = url;
  for (let hop = 0; hop < 5; hop++) {
    const res = await fetch(current, { headers, redirect: 'manual', signal: AbortSignal.timeout(15000) });
    const loc = res.headers.get('location');
    if (res.status < 300 || res.status >= 400 || !loc) return res;
    const next = new URL(loc, current);
    if ((next.protocol !== 'https:' && next.protocol !== 'http:') || !(await isPublicHost(next.hostname)) || NO_FETCH_HOSTS.test(next.hostname)) throw new Error('redirected to a disallowed address');
    current = next.toString();
  }
  throw new Error('too many redirects');
}

/**
 * fetch() for URLs the user typed (custom feeds, careers pages): refuses private/internal
 * addresses on the first request and on every redirect hop.
 */
export const guardedFetch: typeof fetch = async (input, init = {}) => {
  let current = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  for (let hop = 0; hop < 5; hop++) {
    const u = new URL(current);
    if (u.protocol !== 'https:' || !(await isPublicHost(u.hostname))) throw new Error('This address is not a public https:// URL');
    const res = await fetch(current, { ...init, redirect: 'manual' });
    const loc = res.headers.get('location');
    if (res.status < 300 || res.status >= 400 || !loc) return res;
    current = new URL(loc, current).toString();
  }
  throw new Error('too many redirects');
};

@Injectable()
export class JobsService {
  private readonly logger = new Logger('Jobs');
  constructor(
    private readonly db: DbService,
    private readonly ai: AiService,
    private readonly matching: MatchingService,
    private readonly audit: AuditService,
    private readonly profile: ProfileService,
  ) {}

  /** Normalise one raw job into the common schema, classified with the user's location preferences. */
  normalize(raw: RawJob, source: string, sourceLabel: string, now = new Date(), prefs?: LocationPreferences) {
    const description = stripHtml(raw.description ?? '').slice(0, 50000);
    const title = stripHtml(raw.title).slice(0, 300);
    const requirements = extractRequirements(title, description, raw.company);
    const employmentType = raw.kind === 'freelance' ? 'freelance' : raw.kind === 'contract' ? 'contract' : detectEmploymentType(`${raw.employmentType ?? ''} ${title} ${description.slice(0, 1500)}`);
    const kind = raw.kind ?? (employmentType === 'freelance' ? 'freelance' : employmentType === 'contract' ? 'contract' : 'job');
    // Some feeds put markup in location/company (seen: "Remote (HQ </strong> Remote - India)").
    const rawLocation = raw.location ? stripHtml(raw.location).slice(0, 300) || null : null;
    const loc = classifyLocation({ location: rawLocation, remote: raw.remote, country: raw.country, description, kind }, prefs);
    const ageDays = raw.postedAt ? (now.getTime() - raw.postedAt.getTime()) / 86400_000 : null;
    return {
      kind,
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

  async ingest(userId: string, raws: RawJob[], source: string, sourceLabel: string): Promise<IngestResult> {
    const now = new Date();
    const res: IngestResult = { fetched: raws.length, created: 0, updated: 0, duplicates: 0, skipped: 0, createdIds: [] };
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
      if (existing) {
        const sources: any[] = existing.sources ?? [];
        const s = sources.find((x) => x.source === source && (x.externalId ?? null) === (n.externalId ?? null));
        if (s) s.lastSeenAt = now;
        else sources.push(link);
        const set: Record<string, unknown> = { sources, lastSeenAt: now };
        // A feed re-sighting refreshes status; a manual re-import never upgrades an unverified listing.
        if (!source.startsWith('manual') && !existing.importedManually && (existing.status === 'possibly_active' || existing.status === 'unverified')) set.status = n.status;
        const changed = reason === 'source_id' && n.descriptionHash !== existing.descriptionHash;
        if (changed) Object.assign(set, { description: n.description, descriptionHash: n.descriptionHash, requirements: n.requirements, wordingWarnings: n.wordingWarnings });
        await this.db.jobs.updateOne({ _id: existing._id }, { $set: set });
        if (reason === 'source_id') res.updated++;
        else res.duplicates++;
        // Re-match only when the description really changed.
        if (changed) (res.changedIds ??= []).push(String(existing._id));
        continue;
      }
      try {
        const doc = await this.db.jobs.create({ userId, ...n, sources: [link], firstSeenAt: now, lastSeenAt: now, lastVerifiedAt: now });
        res.created++;
        res.createdIds.push(String(doc._id));
      } catch (e) {
        if ((e as { code?: number }).code === 11000) res.duplicates++;
        else throw e;
      }
    }
    return res;
  }

  async list(userId: string, q: JobQuery) {
    const filter: Record<string, unknown> = { userId: oid(userId), hidden: { $ne: true } };
    if (q.tier !== undefined) filter.locationTier = q.tier;
    if (q.kind) filter.kind = q.kind;
    if (q.kinds) filter.kind = { $in: q.kinds.split(',').filter((k) => (OPPORTUNITY_KINDS as readonly string[]).includes(k)) };
    if (q.status) filter.status = q.status;
    else filter.status = { $nin: ['expired', 'closed'] };
    if (q.source) filter.source = q.source;
    if (q.workMode) filter.workMode = q.workMode;
    if (q.employmentType) filter.employmentType = q.employmentType;
    if (q.saved) filter.saved = true;
    if (q.startup) filter.startup = true;
    if (q.postedWithinDays) filter.$or = [{ postedAt: { $gte: new Date(Date.now() - q.postedWithinDays * 86400_000) } }, { postedAt: null, firstSeenAt: { $gte: new Date(Date.now() - q.postedWithinDays * 86400_000) } }];
    if (q.q) {
      const rx = new RegExp(escapeRegex(q.q), 'i');
      filter.$and = [{ $or: [{ title: rx }, { company: rx }, { tags: rx }, { description: rx }] }];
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
    const pipeline: any[] = [
      { $match: filter },
      { $lookup: { from: 'job_matches', let: { jid: '$_id' }, pipeline: [{ $match: { $expr: { $eq: ['$jobId', '$$jid'] } } }, { $project: { score: 1, 'result.matchedSkills': 1, 'result.missingSkills': 1 } }], as: 'match' } },
      { $unwind: { path: '$match', preserveNullAndEmptyArrays: true } },
    ];
    if (q.minScore != null) pipeline.push({ $match: { 'match.score': { $gte: q.minScore } } });
    const [items, count] = await Promise.all([
      this.db.jobs.aggregate([...pipeline, { $sort: { ...sort, _id: -1 } }, { $skip: (q.page - 1) * q.limit }, { $limit: q.limit }, { $project: { description: { $substrCP: ['$description', 0, 400] }, title: 1, company: 1, location: 1, locationTier: 1, city: 1, workMode: 1, indiaEligible: 1, kind: 1, source: 1, sourceLabel: 1, sources: 1, url: 1, status: 1, postedAt: 1, firstSeenAt: 1, employmentType: 1, salaryText: 1, saved: 1, budget: 1, authorName: 1, deadline: 1, tags: 1, match: 1, injectionWarnings: 1, wordingWarnings: 1 } }]),
      this.db.jobs.aggregate([...pipeline, { $count: 'n' }]),
    ]);
    return paged(items, count[0]?.n ?? 0, q.page, q.limit);
  }

  async get(userId: string, id: string) {
    const job: any = await this.db.jobs.findOne({ _id: id, userId }).lean();
    if (!job) throw new NotFoundException('Job not found');
    const [match, applications, recruiters] = await Promise.all([
      this.db.matches.findOne({ userId, jobId: id }).lean(),
      this.db.applications.find({ userId, jobId: id, deletedAt: null }).select('status title company updatedAt').lean(),
      this.db.recruiters.find({ userId, jobIds: id, deletedAt: null }).select('name role company linkedinUrl email').lean(),
    ]);
    return { ...job, match, applications, recruiters };
  }

  async update(userId: string, id: string, patch: { saved?: boolean; hidden?: boolean; status?: string; notes?: string }) {
    const job = await this.db.jobs.findOneAndUpdate({ _id: id, userId }, { $set: patch }, { new: true }).lean();
    if (!job) throw new NotFoundException('Job not found');
    return job;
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
      await this.db.jobs.updateOne({ _id: id }, { $set: { status: 'unverified', importedManually: true, contact: input.contact ?? null, deadline: toDate(input.deadline), postedAt: toDate(input.postedAt) } });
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
    if (!(await isPublicHost(u.hostname))) throw new BadRequestException('Private or local addresses are not allowed');
    if (NO_FETCH_HOSTS.test(u.hostname)) {
      return { fetched: false, reason: `${u.hostname} does not allow automated access. Open the page, copy the job description, and paste it below.`, draft: { url, title: '', company: '', location: '', description: '' } };
    }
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

  /** Parse a pasted public hiring post into a draft opportunity for review. */
  async parseHiringPost(userId: string, text: string, url?: string | null) {
    const warnings = detectInjection(text);
    if (await this.ai.canRun(userId, false)) {
      try {
        const { data, response } = await this.ai.structured(userId, { task: 'hiring_post_extraction', messages: hiringPostPrompt(text), containsPersonalData: false, temperature: 0 }, hiringPostSchema);
        // Contact details must literally appear in the post.
        const contact = data.contact && text.includes(data.contact.trim()) ? data.contact : null;
        return { method: 'llm', providerId: response.providerId, warnings, draft: { ...data, contact, url: url ?? null, description: data.description || text.slice(0, 4000) } };
      } catch (e) {
        warnings.push(`AI extraction failed: ${(e as Error).message.slice(0, 120)}`);
      }
    }
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    const titleLine = lines.find((l) => /(hiring|looking for|need|seeking|wanted|opening)/i.test(l)) ?? lines[0] ?? 'Hiring post';
    const role = titleLine.match(/(?:hiring|looking for|need|seeking)\s+(?:an?\s+)?(.{3,80}?)(?:[.!,:]|$| to | for | who )/i)?.[1] ?? titleLine.slice(0, 100);
    const email = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ?? null;
    const budget = text.match(/((?:₹|rs\.?|inr|\$|usd)\s?[\d,.]+\s?(?:k|lpa|\/hr|per hour|\/month)?(?:\s?-\s?(?:₹|rs\.?|inr|\$)?\s?[\d,.]+\s?(?:k|lpa|\/hr|per hour|\/month)?)?)/i)?.[1] ?? null;
    const freelance = /(freelanc|contract|project basis|part[\s-]time|gig|one[\s-]time)/i.test(text);
    const loc = classifyLocation({ location: text.slice(0, 500), description: text }, await this.profile.locationPrefs(userId));
    return {
      method: 'heuristic',
      warnings,
      draft: {
        title: role.replace(/^(a|an)\s/i, '').trim(),
        company: null,
        authorName: null,
        description: text.slice(0, 6000),
        skills: extractSkills(text),
        experience: text.match(/\d+\+?\s*(?:years|yrs)[^.\n]*/i)?.[0] ?? null,
        budget,
        paymentType: /hour|\/hr/i.test(text) ? 'hourly' : budget ? 'fixed' : null,
        duration: text.match(/\b(\d+\s*(?:weeks?|months?))\b/i)?.[1] ?? null,
        location: loc.city ?? (/remote/i.test(text) ? 'Remote' : null),
        remote: /remote|wfh|work from home/i.test(text),
        deadline: null,
        contact: email,
        kind: freelance ? 'freelance' : 'hiring_post',
        url: url ?? null,
      },
    };
  }

  /** Mark stale listings. Never deletes: application history is preserved. */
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
    const cursor = this.db.jobs.find({ userId }).select('location country description kind source title workMode').lean().cursor();
    for await (const j of cursor as AsyncIterable<any>) {
      const loc = classifyLocation({ location: j.location, country: j.country, description: j.description, kind: j.kind, remote: j.workMode === 'remote' ? true : null }, prefs);
      await this.db.jobs.updateOne({ _id: j._id }, { $set: { locationTier: loc.tier, workMode: loc.workMode, indiaEligible: loc.indiaEligible, city: loc.city, relocation: loc.relocation } });
      n++;
    }
    return n;
  }

  async expiryCheck(userId: string) {
    const now = Date.now();
    const r1 = await this.db.jobs.updateMany({ userId, status: { $in: ['active', 'possibly_active', 'unverified'] }, expiresAt: { $lt: new Date(now) } }, { $set: { status: 'expired' } });
    const r2 = await this.db.jobs.updateMany({ userId, status: 'active', importedManually: { $ne: true }, lastSeenAt: { $lt: new Date(now - 7 * 86400_000) } }, { $set: { status: 'possibly_active' } });
    const r3 = await this.db.jobs.updateMany({ userId, status: 'possibly_active', importedManually: { $ne: true }, lastSeenAt: { $lt: new Date(now - 30 * 86400_000) } }, { $set: { status: 'expired' } });
    const r4 = await this.db.jobs.updateMany({ userId, kind: { $in: ['freelance', 'hiring_post'] }, deadline: { $lt: new Date(now) }, status: { $nin: ['expired', 'closed'] } }, { $set: { status: 'expired' } });
    return { expiredByDate: r1.modifiedCount, possiblyActive: r2.modifiedCount, expiredUnseen: r3.modifiedCount, expiredDeadline: r4.modifiedCount };
  }

  async stats(userId: string) {
    const uid = oid(userId);
    const [byTier, byKind, bySource, byStatus] = await Promise.all([
      this.db.jobs.aggregate([{ $match: { userId: uid, hidden: { $ne: true }, status: { $nin: ['expired', 'closed'] } } }, { $group: { _id: '$locationTier', count: { $sum: 1 } } }]),
      this.db.jobs.aggregate([{ $match: { userId: uid, hidden: { $ne: true }, status: { $nin: ['expired', 'closed'] } } }, { $group: { _id: '$kind', count: { $sum: 1 } } }]),
      this.db.jobs.aggregate([{ $match: { userId: uid } }, { $group: { _id: '$source', count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
      this.db.jobs.aggregate([{ $match: { userId: uid } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    ]);
    const map = (rows: any[]) => Object.fromEntries(rows.map((r) => [String(r._id), r.count]));
    return { byTier: map(byTier), byKind: map(byKind), bySource: map(bySource), byStatus: map(byStatus) };
  }
}

export function robotsDisallows(txt: string, path: string): boolean {
  let applies = false;
  const rules: string[] = [];
  for (const line of txt.split('\n')) {
    const [k, ...v] = line.split(':');
    const key = k.trim().toLowerCase();
    const val = v.join(':').trim();
    if (key === 'user-agent') applies = val === '*' || /careeros/i.test(val);
    else if (applies && key === 'disallow' && val) rules.push(val);
  }
  return rules.some((r) => path.startsWith(r.replace(/\*.*$/, '')));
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
const urlSchema = z.object({ url: z.string().url().max(2000) });
const locationSettingsSchema = z.object({ locations: locationPreferencesSchema, careerFields: z.array(z.string().max(40)).max(5).optional() });

@ApiTags('jobs')
@Controller('jobs')
export class JobsController {
  constructor(private readonly svc: JobsService) {}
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
  @Patch(':id')
  update(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(updateSchema)) body: z.infer<typeof updateSchema>) {
    return this.svc.update(u.id, id, body);
  }
  @Delete(':id')
  hide(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.update(u.id, id, { hidden: true });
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

@Module({ imports: [AiModule, MatchingModule, ProfileModule], providers: [JobsService, LocationMigration], controllers: [JobsController], exports: [JobsService] })
export class JobsModule {}
