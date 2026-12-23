import { BadRequestException, Body, Controller, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { ASK_FIRST, MAX_POST, NO_SCAN_RULES, POST_PLATFORMS, RECORD_STATES, canonicalizeUrl, editKey, isListed, leaveOut, linkedinKey, platformLabel, platformOf, postAddSchema, postEditSchema, postWords, type PostChannel, type PostEdits, type ScanRules } from '@careeros/shared';
import { mailText, parseEml, readJobMail, type AlertJob } from '@careeros/integrations';
import { extractText, sniffDocument } from '@careeros/document-engine';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AgentTask } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, TokenScope, ZodPipe, escapeRegex, paged } from '../../common/common';
import { oneAtATime } from '../../common/one-at-a-time';
import { readPicture, sniffPicture } from '../../common/picture';
import { config } from '../../config';
import { AuditService } from '../../database/audit.service';
import { DbService } from '../../database/database.module';
import { JobsModule, JobsService } from '../jobs/jobs';
import { LifecycleService, readingOf, type ReadPost } from '../jobs/lifecycle';
import { PostReader, postInstructions } from '../jobs/post-reader';
import { MatchingModule, MatchingService } from '../matching/matching';
import { RecruitersModule, RecruitersService } from '../recruiters/recruiters';

export interface PostInput {
  text: string;
  url?: string | null;
  platform?: string | null;
  authorName?: string | null;
  authorUrl?: string | null;
  authorHeadline?: string | null;
  postedAt?: string | Date | null;
  channel: PostChannel;
  source?: string | null;
  sourceLabel?: string | null;
  externalId?: string | null;
  emailId?: string | null;
  fileName?: string | null;
}
const DAY = 86400_000;
const hashOf = (text: string) => createHash('sha1').update(postWords(text)).digest('hex');

/** Posts that announce work: kept as they came, read, and turned into openings when you, or a clear rule, say so. */
@Injectable()
export class PostsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly jobs: JobsService,
    private readonly reader: PostReader,
    private readonly life: LifecycleService,
    private readonly matching: MatchingService,
    private readonly contacts: RecruitersService,
  ) {}

  private async one(userId: string, id: string): Promise<any> {
    const r = await this.db.records.findOne({ _id: id, userId }).lean();
    if (!r) throw new NotFoundException('Post not found');
    return r;
  }

  // ---------- coming in ----------

  /** Keep a post and read it. The same post twice is kept once. */
  add(userId: string, input: PostInput, opts: { ai?: boolean } = {}): Promise<{ id: string; duplicate: boolean }> {
    return oneAtATime(`posts:${userId}`, async () => {
      const text = input.text.slice(0, 60_000);
      const canonicalUrl = canonicalizeUrl(input.url);
      const textHash = text.trim() ? hashOf(text) : undefined;
      if (input.externalId) {
        const was: any = await this.db.records.findOne({ userId, source: input.source, externalId: input.externalId }).select('_id').lean();
        if (was) return { id: String(was._id), duplicate: true };
      }
      // Same words by the same author. Another author with the same words is another post, and a sign to check.
      const same: any[] = await this.db.records.find({ userId, textRemovedAt: null, $or: [...(textHash ? [{ textHash }] : []), ...(canonicalUrl ? [{ canonicalUrl }] : [])] }).select('textHash canonicalUrl authorName authorUrl postedAt text').limit(20).lean();
      const day = (d: unknown) => (d ? Math.floor(+new Date(d as string) / DAY) : null);
      const twin = same.find((r) => (textHash ? r.textHash === textHash && (!r.authorName || !input.authorName || r.authorName.toLowerCase() === input.authorName.toLowerCase()) && (r.canonicalUrl === canonicalUrl || !r.canonicalUrl || !canonicalUrl) && (day(r.postedAt) === day(input.postedAt) || !r.postedAt || !input.postedAt) : r.canonicalUrl === canonicalUrl));
      if (twin) return { id: String(twin._id), duplicate: true };
      // You gave the address first and the words now.
      const waiting = canonicalUrl ? same.find((r) => r.canonicalUrl === canonicalUrl && !r.text) : null;
      const platform = input.platform ?? platformOf(input.url) ?? null;
      const doc = {
        platform: platform === 'web' && !input.url ? null : platform, channel: input.channel, source: input.source ?? undefined, sourceLabel: input.sourceLabel ?? undefined, url: input.url || null, canonicalUrl, externalId: input.externalId ?? undefined, text, textHash,
        authorName: input.authorName || null, authorUrl: input.authorUrl || null, authorHeadline: input.authorHeadline || null, postedAt: input.postedAt ? new Date(input.postedAt) : null, emailId: input.emailId ?? undefined, fileName: input.fileName ?? undefined,
      };
      const rec: any = waiting ? await this.db.records.findOneAndUpdate({ _id: waiting._id }, { $set: doc }, { new: true }).lean() : (await this.db.records.create({ userId, ...doc, capturedAt: new Date(), state: 'check' })).toObject();
      if (!text.trim()) await this.db.records.updateOne({ _id: rec._id }, { $set: { reason: 'no_text' } });
      else await this.read(userId, rec, opts);
      return { id: String(rec._id), duplicate: false };
    });
  }

  /** Read (again) and judge. Your corrections stay. */
  private async read(userId: string, rec: any, opts: { ai?: boolean } = {}) {
    const r = await this.reader.read(userId, rec.text, { platform: rec.platform, authorName: rec.authorName, authorUrl: rec.authorUrl, authorHeadline: rec.authorHeadline, ...(rec.postedAt ? { now: new Date(rec.postedAt) } : {}) }, opts);
    const full = { ...rec, reading: r.reading, readBy: r.readBy };
    const long = rec.text.length > MAX_POST ? [`Only the first ${MAX_POST.toLocaleString('en-US')} characters were read.`] : [];
    await this.db.records.updateOne({ _id: rec._id }, { $set: { reading: r.reading, readBy: r.readBy, warnings: [...r.warnings, ...long, ...(postInstructions(rec.text).length ? ['The post contains instructions for a program. They were not followed.'] : [])], ...(await this.judge(userId, full)) } });
    return full;
  }

  /** What is known about each opening before it is saved: is it here already, what is worth checking, how it fits. */
  private async judge(userId: string, rec: any) {
    const r = readingOf(rec);
    const settled = new Set((rec.jobIds ?? []).map(String));
    const found: any[] = [];
    for (const o of r.openings) {
      if (!o.title) continue;
      const draft = await this.life.draft(userId, rec, r, o);
      const [hit, trust, match] = await Promise.all([this.life.find(userId, this.life.likeOpening(rec, r, o)), this.life.trust(userId, draft), this.matching.preview(userId, draft)]);
      const job: any = hit ? await this.db.jobs.findOne({ _id: hit.id, userId }).select('title company status url sourceLabel').lean() : null;
      found.push({ key: o.key, same: hit && job && !settled.has(hit.id) ? { jobId: hit.id, relation: hit.relation, sure: hit.sure, why: hit.why, title: job.title, company: job.company ?? null, status: job.status } : null, trust: { level: trust.level, reasons: trust.reasons }, score: match.score, known: 'known' in match ? match.known : null, matched: match.matchedSkills, missing: match.missingSkills });
    }
    const closes = r.kind === 'closed' ? await this.closes(userId, rec, r) : null;
    if (settled.size && rec.state === 'listed') return { found };
    const state = rec.state === 'dismissed' ? 'dismissed' : r.kind === 'not_opening' || (r.kind === 'closed' && !closes) ? 'filed' : 'check';
    const reason = r.kind === 'unclear' ? 'unclear' : r.kind === 'not_opening' ? 'not_opening' : r.kind === 'closed' ? 'closed' : !r.openings.some((o) => o.title) ? 'no_title' : null;
    return { found: closes ? [...found.map((f) => ({ ...f, same: null })), { key: null, closes }] : found, state, reason };
  }

  /** "Position closed": which saved opening it is about. Sure with the same address, or the same author and role. */
  private async closes(userId: string, rec: any, r: ReadPost) {
    const open = { userId, mergedInto: null, status: { $nin: ['closed', 'expired'] } };
    const pick = 'title company status authorName authorUrl url';
    const canonical = canonicalizeUrl(rec.url);
    if (rec.url) {
      const at: any = await this.db.jobs.findOne({ ...open, origin: 'post', $or: [{ url: rec.url }, { 'sources.url': rec.url }, ...(canonical ? [{ canonicalUrl: canonical }] : [])] }).select(pick).lean();
      if (at) return { jobId: String(at._id), title: at.title, company: at.company ?? null, sure: true, why: ['Same address'] };
    }
    for (const o of r.openings) {
      const hit = o.title ? await this.life.find(userId, this.life.likeOpening(rec, r, o)) : null;
      const job: any = hit ? await this.db.jobs.findOne({ _id: hit.id, ...open }).select(pick).lean() : null;
      if (job) return { jobId: hit!.id, title: job.title, company: job.company ?? null, sure: hit!.sure && hit!.why.includes('Same author'), why: hit!.why };
    }
    const who = rec.authorUrl ? { authorUrl: rec.authorUrl } : rec.authorName ? { authorName: rec.authorName } : null;
    const theirs: any[] = who ? await this.db.jobs.find({ ...open, ...who }).select(pick).limit(3).lean() : [];
    return theirs.length === 1 ? { jobId: String(theirs[0]._id), title: theirs[0].title, company: theirs[0].company ?? null, sure: false, why: ['The only open post by this person'] } : null;
  }

  /**
   * A post from a source that is read automatically. Clear openings are listed by rule, clear repeats are joined, everything
   * that is not clear waits for you. Nobody becomes a contact this way.
   */
  async take(userId: string, input: PostInput, rules: ScanRules = NO_SCAN_RULES, opts: { ai?: boolean } = {}): Promise<{ result: 'known' | 'listed' | 'joined' | 'check' | 'filed' | 'left_out'; jobIds: string[]; changed: string[] }> {
    const { id, duplicate } = await this.add(userId, input, opts);
    if (duplicate) return { result: 'known', jobIds: [], changed: [] };
    const rec = await this.one(userId, id);
    const r = readingOf(rec);
    const file = async (reason: string) => void (await this.db.records.updateOne({ _id: rec._id }, { $set: { state: 'filed', reason, decidedBy: 'rule', decidedAt: new Date() } }));
    const over = (rec.found ?? []).find((f: any) => f.closes)?.closes;
    if (over?.sure) {
      await this.close(userId, rec, over.jobId, 'rule');
      return { result: 'filed', jobIds: [], changed: [over.jobId] };
    }
    if (rec.state === 'filed') return { result: 'filed', jobIds: [], changed: [] };
    const named = r.openings.filter((o) => o.title);
    if (named.length && named.every((o) => leaveOut({ title: o.title!.value, description: rec.text, minYears: o.years?.value.min ?? null, postedAt: rec.postedAt }, rules))) {
      await file('left_out');
      return { result: 'left_out', jobIds: [], changed: [] };
    }
    const clear = isListed(r.kind) && r.sure === 'high' && named.length > 0 && named.every((o) => o.title!.sure !== 'low') && (rec.found ?? []).every((f: any) => !ASK_FIRST.includes(f.trust?.level) && (!f.same || f.same.sure));
    if (!clear) return { result: 'check', jobIds: [], changed: [] };
    const out = await this.accept(userId, id, { by: 'rule', contact: false });
    return { result: out.created.length ? 'listed' : 'joined', jobIds: out.created, changed: out.joined };
  }

  /** Jobs named in an alert email. They are formal listings, with little text: only what the email says is kept. */
  async takeAlert(userId: string, mail: { emailId: string | null; subject: string; date: Date | null; text: string; from?: string | null; fileName?: string | null }, jobs: AlertJob[], rules: ScanRules = NO_SCAN_RULES) {
    const platform = jobs[0]!.platform;
    const label = `${platformLabel(platform)} alert`;
    const externalId = mail.emailId ? `mail:${mail.emailId}` : null;
    if (externalId && (await this.db.records.exists({ userId, source: `alert:${platform}`, externalId }))) return { known: true, created: [] as string[], total: jobs.length, id: null as string | null };
    const r = await this.jobs.ingest(userId, jobs.map((j) => ({ externalId: j.externalId, url: j.url, title: j.title, company: j.company, location: j.location, remote: /\bremote\b/i.test(j.location ?? '') || null, description: j.text, salaryText: j.salaryText, postedAt: null })), `alert:${platform}`, label, rules, { short: true, platform });
    const rec: any = await this.db.records.create({ userId, platform, channel: 'email', source: `alert:${platform}`, sourceLabel: label, externalId: externalId ?? undefined, text: `${mail.subject}\n\n${jobs.map((j) => `${j.text}\n${j.url}`).join('\n\n')}`, capturedAt: new Date(), postedAt: mail.date, state: 'listed', reason: 'alert', jobIds: [...r.createdIds, ...(r.sameIds ?? [])], emailId: mail.emailId ?? undefined, fileName: mail.fileName ?? undefined, decidedAt: new Date(), decidedBy: 'rule' });
    if (r.createdIds.length) await this.matching.matchJobs(userId, r.createdIds, { force: true });
    return { known: false, created: r.createdIds, total: jobs.length, id: String(rec._id) };
  }

  /** A picture, PDF, Word file, text file or saved email. */
  async addFile(userId: string, file: Express.Multer.File | undefined, meta: Partial<PostInput>) {
    if (!file) throw new BadRequestException('No file uploaded (field "file")');
    if (file.size > config().MAX_UPLOAD_MB * 1024 * 1024) throw new BadRequestException(`File exceeds ${config().MAX_UPLOAD_MB} MB`);
    const fileName = file.originalname.replace(/[^\w.\- ()]/g, '_').slice(0, 120);
    const base = { ...meta, fileName };
    if (sniffPicture(file.buffer)) {
      const { text, confidence } = await readPicture(file.buffer);
      if (text.replace(/\s/g, '').length < 20) throw new BadRequestException('No text was found in this picture. Copy the text of the post instead.');
      const r = await this.add(userId, { ...base, text, channel: 'picture' });
      if (confidence < 70) await this.db.records.updateOne({ _id: r.id, userId }, { $addToSet: { warnings: 'The picture was hard to read. Compare the text with the post.' } });
      return { ...r, ...(await this.get(userId, r.id)) };
    }
    const doc = sniffDocument(file.buffer);
    if (doc) {
      const text = await extractText(file.buffer, doc).then((x) => x.text, () => '');
      if (text.replace(/\s/g, '').length < 20) throw new BadRequestException('No text could be read from this file. If it is a scan, save the page as a picture and add that.');
      const r = await this.add(userId, { ...base, text, channel: 'file' });
      return { ...r, ...(await this.get(userId, r.id)) };
    }
    const mail = parseEml(file.buffer);
    if (mail) {
      const seen = readJobMail(mail);
      if (seen.kind === 'other') throw new BadRequestException(`${seen.why}. Nothing was added.`);
      if (seen.kind === 'alert') {
        const out = await this.takeAlert(userId, { emailId: mail.id, subject: mail.subject, date: mail.date, text: mailText(mail), fileName }, seen.jobs);
        return { alert: { label: seen.label, total: out.total, created: out.created.length, known: out.known } };
      }
      const r = await this.add(userId, { ...base, text: seen.text, channel: 'email', platform: meta.platform ?? 'email', authorName: meta.authorName || mail.fromName, postedAt: meta.postedAt ?? mail.date, emailId: mail.id });
      return { ...r, ...(await this.get(userId, r.id)) };
    }
    if (file.buffer.subarray(0, 4096).includes(0)) throw new BadRequestException('Accepted: PNG, JPEG, WebP, PDF, Word (docx), an email file (eml) or a text file.');
    const text = file.buffer.toString('utf8');
    if (text.trim().length < 20) throw new BadRequestException('The file has no text.');
    const r = await this.add(userId, { ...base, text, channel: 'file' });
    return { ...r, ...(await this.get(userId, r.id)) };
  }

  /** A post typed or pasted, or only its address. Pages that may be read are opened; the others are left alone. */
  async addPasted(userId: string, b: z.infer<typeof postAddSchema>, channel: PostChannel = 'paste') {
    let text = b.text ?? '';
    let note: string | null = null;
    if (!text.trim() && b.url) {
      const page = await this.jobs.previewUrl(b.url);
      if (page.fetched) text = [page.draft.title, page.draft.company, page.draft.location, '', page.draft.description].filter((x) => x != null).join('\n').trim();
      note = page.fetched ? null : page.reason;
      channel = 'link';
    }
    const r = await this.add(userId, { ...b, text, channel });
    return { ...r, note, ...(await this.get(userId, r.id)) };
  }

  // ---------- the feed ----------

  private view(rec: any, jobs: Map<string, any>, full = false) {
    const r = rec.reading ? readingOf(rec) : null;
    const edited = !!rec.edits && Object.keys(rec.edits).length > 0;
    return {
      id: String(rec._id), platform: rec.platform ?? null, platformLabel: rec.sourceLabel ?? platformLabel(rec.platform) ?? 'Pasted text', channel: rec.channel, url: rec.url ?? null, author: { name: r?.publisher.name?.value ?? rec.authorName ?? null, url: rec.authorUrl ?? r?.publisher.profileUrl ?? null, headline: rec.authorHeadline ?? null },
      postedAt: rec.postedAt ?? null, capturedAt: rec.capturedAt, state: rec.state, reason: rec.reason ?? null, decidedBy: rec.decidedBy ?? null, readBy: rec.readBy ?? null, warnings: rec.warnings ?? [], edited, fileName: rec.fileName ?? null, textRemoved: !!rec.textRemovedAt, hasText: !!rec.text,
      text: full ? rec.text : (rec.text ?? '').slice(0, 280), kind: r?.kind ?? null, sure: r?.sure ?? null, reasons: r?.reasons ?? [], tags: r?.tags ?? [], publisher: r?.publisher ?? null,
      openings: (r?.openings ?? []).map((o) => ({ ...o, ...((rec.found ?? []).find((f: any) => f.key === o.key) ?? {}) })), closes: (rec.found ?? []).find((f: any) => f.closes)?.closes ?? null,
      jobs: (rec.jobIds ?? []).map((id: unknown) => jobs.get(String(id))).filter(Boolean), contactId: rec.contactId ? String(rec.contactId) : null,
    };
  }

  private async jobsOf(userId: string, recs: any[]) {
    const ids = recs.flatMap((r) => r.jobIds ?? []);
    const rows: any[] = ids.length ? await this.db.jobs.find({ userId, _id: { $in: ids } }).select('title company status location').lean() : [];
    return new Map(rows.map((j) => [String(j._id), { id: String(j._id), title: j.title, company: j.company ?? null, status: j.status, location: j.location ?? null }]));
  }

  async list(userId: string, q: z.infer<typeof feedQuery>) {
    const f: Record<string, unknown> = { userId, reason: { $ne: 'alert' }, $or: [{ channel: { $ne: 'source' } }, { reading: { $ne: null } }] };
    if (q.platform) f.platform = q.platform;
    if (q.q) { const rx = new RegExp(escapeRegex(q.q), 'i'); f.$and = [{ $or: [{ text: rx }, { authorName: rx }] }]; }
    const [items, total, groups, platforms] = await Promise.all([
      this.db.records.find({ ...f, ...(q.state ? { state: q.state } : {}) }).sort({ capturedAt: -1, _id: -1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean() as Promise<any[]>,
      this.db.records.countDocuments({ ...f, ...(q.state ? { state: q.state } : {}) }),
      Promise.all(RECORD_STATES.map((s) => this.db.records.countDocuments({ ...f, state: s }))),
      this.db.records.distinct('platform', { userId, reason: { $ne: 'alert' } }) as Promise<Array<string | null>>,
    ]);
    const jobs = await this.jobsOf(userId, items);
    return { ...paged(items.map((r) => this.view(r, jobs)), total, q.page, q.limit), counts: Object.fromEntries(RECORD_STATES.map((s, i) => [s, groups[i]])), platforms: platforms.filter((p): p is string => !!p).sort().map((p) => ({ key: p, label: platformLabel(p) })) };
  }

  async get(userId: string, id: string) {
    const rec = await this.one(userId, id);
    return this.view(rec, await this.jobsOf(userId, [rec]), true);
  }

  /** Your corrections. The text of the post itself can be given once, when only the address was known. */
  async correct(userId: string, id: string, b: z.infer<typeof postEditSchema>) {
    const rec = await this.one(userId, id);
    if (rec.textRemovedAt) throw new BadRequestException('The text of this post was deleted.');
    const { text, url, postedAt, authorName, authorUrl, authorHeadline, ...edits } = b;
    const set: Record<string, unknown> = {};
    if (text !== undefined) {
      if (rec.text) throw new BadRequestException('The original text is kept as it is. Correct the fields, or add the post again.');
      Object.assign(set, { text, textHash: hashOf(text) });
    }
    if (url !== undefined) Object.assign(set, { url: url || null, canonicalUrl: canonicalizeUrl(url), platform: rec.platform ?? platformOf(url) });
    if (postedAt !== undefined) set.postedAt = postedAt ? new Date(postedAt) : null;
    for (const [k, v] of Object.entries({ authorName, authorUrl, authorHeadline })) if (v !== undefined) set[k] = v || null;
    const was: PostEdits = rec.edits ?? {};
    const next: PostEdits = { ...was, ...(edits.kind ? { kind: edits.kind } : {}), ...(edits.added ? { added: edits.added as PostEdits['added'] } : {}), ...(edits.publisher ? { publisher: { ...was.publisher, ...edits.publisher } } : {}) };
    if (edits.openings) {
      next.openings = { ...was.openings };
      for (const [k, e] of Object.entries(edits.openings)) next.openings[editKey(k)] = { ...was.openings?.[editKey(k)], ...(e as object) };
    }
    if (Object.keys(next).length) set.edits = next;
    const full: any = await this.db.records.findOneAndUpdate({ _id: rec._id }, { $set: set }, { new: true }).lean();
    // Who wrote it, or when, changes how the text is read.
    if (full.text && (!full.reading || ['authorName', 'authorUrl', 'authorHeadline', 'postedAt'].some((k) => k in set))) await this.read(userId, full);
    else if (full.reading) await this.db.records.updateOne({ _id: rec._id }, { $set: await this.judge(userId, full) });
    return this.get(userId, id);
  }

  async reread(userId: string, id: string) {
    const rec = await this.one(userId, id);
    if (!rec.text) throw new BadRequestException(rec.textRemovedAt ? 'The text of this post was deleted.' : 'Paste the text of the post first.');
    // Reading again brings a dismissed post back.
    await this.read(userId, { ...rec, state: rec.jobIds?.length ? 'listed' : 'check' });
    return this.get(userId, id);
  }

  // ---------- your decision ----------

  /** Openings of the post go into your list. For one that is here already you say: the same, or another one. */
  accept(userId: string, id: string, b: { openings?: string[]; join?: Record<string, string | null>; contact?: boolean; by?: 'you' | 'rule' }) {
    return oneAtATime(`accept:${userId}`, async () => {
      const by = b.by ?? 'you';
      const rec = await this.one(userId, id);
      if (!rec.reading) throw new BadRequestException(rec.textRemovedAt ? 'The text of this post was deleted.' : 'Paste the text of the post first.');
      const r = readingOf(rec);
      const over = (rec.found ?? []).find((f: any) => f.closes)?.closes;
      if (r.kind === 'closed') {
        if (!over) throw new BadRequestException('This post says that the position is closed. If that is wrong, change its type first.');
        await this.close(userId, rec, over.jobId, by);
        return { created: [] as string[], joined: [] as string[], closed: over.jobId as string, contact: null, post: await this.get(userId, id) };
      }
      const pick = r.openings.filter((o) => o.title && (!b.openings || b.openings.includes(o.key)));
      if (!pick.length) throw new BadRequestException('Give the opening a title first.');
      const created: string[] = [];
      const joined: string[] = [];
      for (const o of pick) {
        const already: any = await this.db.jobs.findOne({ userId, externalId: `${rec._id}:${o.key}` }).select('_id hidden mergedInto').lean();
        if (already || (await this.db.jobMerges.exists({ userId, recordId: rec._id, 'moved.key': o.key, undoneAt: null }))) {
          if (already?.hidden && !already.mergedInto) await this.db.jobs.updateOne({ _id: already._id }, { $set: { hidden: false } });
          continue;
        }
        const seen = this.life.likeOpening(rec, r, o);
        const hit = await this.life.find(userId, seen, created);
        const choice = b.join?.[o.key];
        const target = choice === null ? null : (choice ?? (hit?.sure ? hit.id : null));
        if (target) {
          const why = target === hit?.id ? hit : null;
          await this.life.joinPost(userId, target, rec, r, o, { relation: why?.relation ?? 'same', why: why?.why ?? ['You said so'], by });
          joined.push(target);
        } else {
          const jobId = await this.life.create(userId, rec, r, o);
          created.push(jobId);
          if (hit && choice === null) await this.life.apart(userId, jobId, hit.id);
          else if (hit) await this.life.offer(userId, jobId, hit);
        }
      }
      const ids = [...new Set([...created, ...joined])];
      if (ids.length) await this.matching.matchJobs(userId, ids, { force: true });
      const contact = b.contact === false ? null : await this.contact(userId, rec, r, ids);
      await this.db.records.updateOne({ _id: rec._id }, { $set: { state: 'listed', decidedAt: new Date(), decidedBy: by, reason: null, ...(contact ? { contactId: contact.id } : {}) } });
      await this.audit.log({ userId, action: 'post.listed', entity: 'source_record', entityId: id, meta: { created: created.length, joined: joined.length, by } });
      return { created, joined, closed: null, contact, post: await this.get(userId, id) };
    });
  }

  private async close(userId: string, rec: any, jobId: string, by: 'you' | 'rule') {
    await this.db.jobs.updateOne({ _id: jobId, userId }, { $set: { status: 'closed' } });
    await this.db.records.updateOne({ _id: rec._id }, { $set: { state: 'filed', reason: 'closed', decidedAt: new Date(), decidedBy: by }, $addToSet: { jobIds: jobId } });
    await this.audit.log({ userId, action: 'job.closed_by_post', entity: 'job', entityId: jobId, meta: { record: String(rec._id), by } });
  }

  async dismiss(userId: string, id: string) {
    const rec = await this.one(userId, id);
    if (rec.jobIds?.length) throw new BadRequestException('This post already led to an opening. Hide the opening instead.');
    await this.db.records.updateOne({ _id: rec._id }, { $set: { state: 'dismissed', decidedAt: new Date(), decidedBy: 'you' } });
    return this.get(userId, id);
  }

  /** The author becomes a contact, with nothing but what the post says. Known people are recognised by address, not by name alone. */
  private async contact(userId: string, rec: any, r: ReadPost, jobIds: string[]) {
    const p = r.publisher;
    const name = p.name?.value ?? rec.authorName;
    if (!name) return null;
    const url: string | null = rec.authorUrl ?? p.profileUrl ?? null;
    const company = r.openings.find((o) => o.company)?.company?.value ?? null;
    const linkedin = url && platformOf(url) === 'linkedin' ? url : null;
    const type = p.type?.value ?? 'unknown';
    const input = {
      name, company: type === 'agency' ? null : company, role: rec.authorHeadline?.slice(0, 160) ?? null, linkedinUrl: linkedin, email: p.email?.value ?? null, phone: p.phone?.value ?? null, profileUrl: url, platform: rec.platform ?? null, sourceUrl: rec.url ?? null,
      category: (type === 'founder' ? 'founder' : type === 'individual' || r.kind === 'project' ? 'client' : ['hr', 'recruiter', 'agency'].includes(type) ? 'recruiter' : type === 'employee' ? 'professional' : 'recruiter') as 'recruiter', status: 'new' as const, tags: ['hiring post'],
    };
    const norm = linkedinKey(url);
    const known: any = (norm ? await this.db.recruiters.findOne({ userId, deletedAt: null, $or: [{ linkedinNorm: norm }, { profileNorm: norm }] }).lean() : null) ?? (await this.contacts.findDuplicates(userId, input))[0] ?? null;
    if (known) {
      const cur: any = await this.db.recruiters.findOne({ _id: known._id }).lean();
      // Only empty fields are filled. What you wrote stays.
      const fill = Object.fromEntries((['company', 'role', 'linkedinUrl', 'email', 'phone', 'profileUrl', 'platform', 'sourceUrl'] as const).filter((k) => !cur[k] && input[k]).map((k) => [k, input[k]]));
      await this.db.recruiters.updateOne({ _id: known._id }, { $set: { ...fill, ...this.contacts.derived(fill) }, $addToSet: { jobIds: { $each: jobIds } } });
      return { id: String(known._id), name: cur.name as string, created: false };
    }
    const doc: any = await this.contacts.create(userId, { ...input, jobIds } as never, true);
    return { id: String(doc._id), name: doc.name as string, created: true };
  }
}

const feedQuery = z.object({ state: z.enum(RECORD_STATES).optional(), platform: z.string().max(30).optional(), q: z.string().trim().max(100).optional(), page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(50).default(20) });
const acceptSchema = z.object({ openings: z.array(z.string().max(200)).max(20).optional(), join: z.record(z.string().max(200), z.string().regex(/^[a-f0-9]{24}$/).nullable()).optional(), contact: z.boolean().optional() });
const fileMeta = z.object({ url: z.string().url().max(2000).optional().or(z.literal('')), authorName: z.string().trim().max(160).optional(), authorUrl: z.string().url().max(500).optional().or(z.literal('')), platform: z.enum(POST_PLATFORMS as [string, ...string[]]).optional().or(z.literal('')), postedAt: z.string().max(40).optional() });

@ApiTags('posts')
@Controller('posts')
export class PostsController {
  constructor(private readonly svc: PostsService) {}
  @TokenScope('read')
  @Get()
  list(@CurrentUser() u: AuthUser, @Query(new ZodPipe(feedQuery)) q: z.infer<typeof feedQuery>) {
    return this.svc.list(u.id, q);
  }
  @TokenScope('prepare')
  @AgentTask('hiring_posts', 'Read a hiring post')
  @Post()
  add(@CurrentUser() u: AuthUser, @Body(new ZodPipe(postAddSchema)) b: z.infer<typeof postAddSchema>) {
    return this.svc.addPasted(u.id, b);
  }
  @AgentTask('hiring_posts', 'Read a hiring post from a file')
  @Post('file')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024, files: 1 } }))
  file(@CurrentUser() u: AuthUser, @UploadedFile() file: Express.Multer.File, @Body(new ZodPipe(fileMeta)) b: z.infer<typeof fileMeta>) {
    return this.svc.addFile(u.id, file, { ...b, url: b.url || null, authorUrl: b.authorUrl || null, platform: b.platform || null });
  }
  @TokenScope('read')
  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.get(u.id, id);
  }
  @Patch(':id')
  correct(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(postEditSchema)) b: z.infer<typeof postEditSchema>) {
    return this.svc.correct(u.id, id, b);
  }
  @AgentTask('lifecycle', 'Add the openings of a post')
  @Post(':id/accept')
  accept(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(acceptSchema)) b: z.infer<typeof acceptSchema>) {
    return this.svc.accept(u.id, id, b);
  }
  @Post(':id/dismiss')
  dismiss(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.dismiss(u.id, id);
  }
  @AgentTask('hiring_posts', 'Read a post again')
  @Post(':id/reread')
  reread(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.reread(u.id, id);
  }
}

@Module({ imports: [JobsModule, MatchingModule, RecruitersModule], providers: [PostsService], controllers: [PostsController], exports: [PostsService] })
export class PostsModule {}
