import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import {
  extractText,
  parseResumeText,
  fromJsonResume,
  sniffDocument,
  templateOf,
  type ParsedResume,
  type ResumeDocument,
} from '@careeros/document-engine';
import { resumeExtractionPrompt, resumeExtractionSchema } from '@careeros/ai';
import { PRESENCE_TYPES, checkContent, stepsDone, type CheckFinding, type CheckItem, keywordDemand, keywordMatch, skillName, openClaims, profileItemSchema, profileItemUpdateSchema, profileSchema, resumeCreateSchema, resumePatchSchema, resumeVersionSchema, resumeWords, compareResumes, extraKindMissing, skillCategory, skillKey, type OpenClaim, type PresenceType, type ProfileInput, type ProfileItemInput, type ResumeCreate, type ResumePatch, type ResumeVersionInput } from '@careeros/shared';
import { AgentTask } from '../../common/agent-run';
import { AuthUser, CurrentUser, ObjectIdPipe, ZodPipe, TokenScope, oid, fileHeader } from '../../common/common';
import { config } from '../../config';
import { createHash } from 'node:crypto';
import { DbService } from '../../database/database.module';
import { AuditService } from '../../database/audit.service';
import { AiModule, AiService } from '../ai/ai';
import { EvidenceModule, EvidenceService } from '../evidence/evidence';
import { ProfileModule, ProfileService, TRUSTED } from '../profile/profile';
import { ResumeFiles, ResumeFilesController } from './files';
import { StorageService } from '../storage/storage.service';
import { ResumeDrafts, type ResumeParts } from './drafts';

const importSchema = z.object({
  parsed: z.any().optional(),
  profileFields: z.array(z.enum(['fullName', 'headline', 'summary', 'email', 'phone', 'location'])).default([]),
  experiences: z.array(z.number().int().min(0)).default([]),
  projects: z.array(z.number().int().min(0)).default([]),
  education: z.array(z.number().int().min(0)).default([]),
  certifications: z.array(z.number().int().min(0)).default([]),
  skills: z.array(z.string().max(80)).default([]),
  /** The user reviewed the data on the confirmation screen and marks it verified. */
  markVerified: z.boolean().default(false),
});

interface StudioCard {
  application: { id: string; title: string; company: string | null } | null; targetTitle: string | null; company: string | null; type: string; template: { key: string; name: string };
  number: number | null; archived: boolean; step: number; downloaded: { at: Date; format: string } | null; progress: { done: number; total: number }; hints: CheckFinding[];
}

@Injectable()
export class ResumeService {
  constructor(
    private readonly db: DbService,
    private readonly storage: StorageService,
    private readonly files: ResumeFiles,
    private readonly profile: ProfileService,
    private readonly ai: AiService,
    private readonly audit: AuditService,
    private readonly evidence: EvidenceService,
    readonly drafts: ResumeDrafts,
  ) {}

  async upload(userId: string, file: Express.Multer.File | undefined, useAi: boolean) {
    if (!file) throw new BadRequestException('No file uploaded (field "file")');
    if (file.size > config().MAX_UPLOAD_MB * 1024 * 1024) throw new BadRequestException(`File exceeds ${config().MAX_UPLOAD_MB} MB`);
    const kind = sniffDocument(file.buffer);
    // A career profile exported from here, or a file from another tool that writes the open JSON Resume format.
    const json = kind ? null : fromJsonResume(file.buffer.toString('utf8'));
    if (json) return this.uploadJson(userId, file, json);
    if (!kind) throw new BadRequestException('Only PDF, DOCX and JSON Resume files are accepted');
    const { path, sha256 } = await this.storage.save('resumes', userId, file.buffer, kind);
    const dup = await this.db.resumes.findOne({ userId, sha256, kind: 'upload', deletedAt: null }).lean();
    const name = file.originalname.replace(/[^\w.\- ()]/g, '_').slice(0, 120);
    const doc = await this.db.resumes.create({ userId, kind: 'upload', name, fileName: name, mime: kind === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: file.size, storagePath: path, sha256, status: 'uploaded' });
    await this.audit.log({ userId, action: 'resume.upload', entity: 'resume', entityId: String(doc._id), meta: { size: file.size, kind, duplicateOf: dup ? String((dup as any)._id) : null } });
    try {
      const { text, pages } = await extractText(file.buffer, kind);
      if (text.replace(/\s/g, '').length < 50) throw new Error('No selectable text found (scanned PDF?). OCR is not supported; upload a text PDF or DOCX.');
      let parsed: ParsedResume = parseResumeText(text);
      let method: 'heuristic' | 'llm+heuristic' = 'heuristic';
      if (useAi && (await this.ai.canRun(userId, true))) {
        try {
          const { data } = await this.ai.structured(userId, { task: 'resume_extraction', messages: resumeExtractionPrompt(text), containsPersonalData: true, temperature: 0 }, resumeExtractionSchema);
          parsed = mergeParsed(parsed, data as any);
          method = 'llm+heuristic';
        } catch (e) {
          parsed.warnings.push(`AI extraction failed, heuristic result shown: ${(e as Error).message.slice(0, 160)}`);
        }
      } else if (useAi) {
        parsed.warnings.push('AI extraction skipped: no local model or consented provider is configured.');
      }
      await this.db.resumes.updateOne({ _id: doc._id }, { extractedText: text, parsed: { ...parsed, pages }, parseMethod: method, status: 'parsed' });
      return { id: String(doc._id), status: 'parsed', parseMethod: method, parsed, duplicateOf: dup ? String((dup as any)._id) : null };
    } catch (e) {
      await this.db.resumes.updateOne({ _id: doc._id }, { status: 'failed', parsed: { warnings: [(e as Error).message] } });
      throw new BadRequestException(`Could not read the document: ${(e as Error).message}`);
    }
  }

  private async uploadJson(userId: string, file: Express.Multer.File, parsed: ParsedResume) {
    const { path, sha256 } = await this.storage.save('resumes', userId, file.buffer, 'json');
    const dup: any = await this.db.resumes.findOne({ userId, sha256, kind: 'upload', deletedAt: null }).lean();
    const name = file.originalname.replace(/[^\w.\- ()]/g, '_').slice(0, 120);
    const text = [parsed.headline, parsed.summary, ...parsed.experiences.flatMap((e) => [[e.title, e.organization].filter(Boolean).join(', '), ...e.bullets]), ...parsed.projects.flatMap((p) => [p.title, ...p.bullets, p.skills.join(', ')]), parsed.skills.map((s) => s.name).join(', ')].filter(Boolean).join('\n');
    const doc = await this.db.resumes.create({ userId, kind: 'upload', name, fileName: name, mime: 'application/json', size: file.size, storagePath: path, sha256, status: 'parsed', extractedText: text, parsed, parseMethod: 'json_resume' });
    await this.audit.log({ userId, action: 'resume.upload', entity: 'resume', entityId: String(doc._id), meta: { size: file.size, kind: 'json', duplicateOf: dup ? String(dup._id) : null } });
    return { id: String(doc._id), status: 'parsed', parseMethod: 'json_resume', parsed, duplicateOf: dup ? String(dup._id) : null };
  }

  /** What backs figures and skills: achievements with proof, entries with a document attached. */
  private async backing(userId: string) {
    const [achievements, items, skills, profile]: [any[], any[], Awaited<ReturnType<EvidenceService['skills']>>, any] = await Promise.all([
      this.evidence.list(userId),
      this.profile.listItems(userId).then((xs: any[]) => xs.filter((i) => TRUSTED.includes(i.verification))),
      this.evidence.skills(userId),
      this.profile.get(userId),
    ]);
    const shown = new Set(skills.skills.filter((s) => s.strength === 'demonstrated').map((s) => skillKey(s.name)));
    const withProof = await Promise.all(items.map(async (i) => ((await this.profile.resolveRefs(userId, i.evidenceRefs ?? [])).some((r) => r.found) ? [i.title, i.description, ...(i.bullets ?? [])].filter(Boolean).join('\n') : '')));
    // Only what an achievement can prove: its open figures are taken out of the text that backs others.
    const proven = achievements.map((a) => { const text = [a.title, a.situation, a.task, a.action, a.result].filter(Boolean).join('\n'); return a.openFigures.reduce((s: string, c: string) => s.split(c).join(' '), text); });
    const backed = [...proven, ...withProof].join('\n');
    return { backed, shown, items, profile };
  }
  /**
   * Lines in the documents people see that claim something no proof backs: the default resume, cover letters of open
   * applications and texts about the person. A figure counts as backed when an achievement proves it or says how it is known,
   * or when its role or project has a document attached.
   */
  async claims(userId: string) {
    const [versions, letters, texts, { backed, shown, items }]: [any[], any[], any[], Awaited<ReturnType<ResumeService['backing']>>] = await Promise.all([
      this.db.resumes.find({ userId, kind: 'version', deletedAt: null }).select('name content facts isDefault').sort({ isDefault: -1, updatedAt: -1 }).limit(1).lean(),
      this.db.appDocs.find({ userId, type: 'cover_letter', deletedAt: null }).select('title content jobId updatedAt').sort({ updatedAt: -1 }).limit(20).lean(),
      this.db.presence.find({ userId }).select('type text').sort({ updatedAt: -1 }).limit(12).lean(),
      this.backing(userId),
    ]);
    const jobs: any[] = await this.db.jobs.find({ userId, _id: { $in: letters.map((l) => l.jobId).filter(Boolean) } }).select('title company').lean();
    const owner = (line: string) => {
      const i = items.find((x) => ['experience', 'project'].includes(x.type) && (x.bullets ?? []).some((b: string) => b.trim() === line.trim()));
      return i ? { id: String(i._id), type: i.type as string, title: i.title as string } : null;
    };
    const out: Array<OpenClaim & { document: { kind: 'resume' | 'cover_letter' | 'text'; id: string; name: string; href: string }; entry: { id: string; type: string; title: string } | null }> = [];
    const scan = (text: string, document: (typeof out)[number]['document']) => { for (const c of openClaims(text, backed, shown)) out.push({ ...c, document, entry: owner(c.line) }); };
    for (const v of versions) {
      const d = await this.buildDocument(userId, v);
      scan([d.summary, ...d.experience.flatMap((e) => e.bullets), ...d.projects.flatMap((p) => p.bullets)].filter(Boolean).join('\n'), { kind: 'resume', id: String(v._id), name: v.name, href: `/resume-studio?version=${v._id}` });
    }
    for (const l of letters) {
      const j = jobs.find((x) => String(x._id) === String(l.jobId));
      const text = typeof l.content === 'string' ? l.content : (l.content?.text ?? '');
      if (text) scan(text, { kind: 'cover_letter', id: String(l._id), name: `Cover letter${j ? `: ${[j.title, j.company].filter(Boolean).join(', ')}` : ''}`, href: l.jobId ? `/job/${l.jobId}` : '/applications' });
    }
    for (const t of texts) scan(t.text ?? '', { kind: 'text', id: String(t._id), name: PRESENCE_TYPES[t.type as PresenceType]?.label ?? 'Text about you', href: '/brand?view=texts' });
    return { documents: versions.length + letters.length + texts.length, total: out.length, claims: out.slice(0, 40) };
  }

  /** The content rules for a draft: what is missing, unclear or not backed, each with its place in the form. */
  async review(userId: string, r: any, known?: Awaited<ReturnType<ResumeService['backing']>>): Promise<{ items: CheckItem[]; steps: boolean[]; document: ResumeDocument }> {
    const [{ document, leftOut }, { backed, shown, items, profile }] = await Promise.all([this.drafts.build(userId, r), known ?? this.backing(userId)]);
    const text = [document.summary, ...document.experience.flatMap((e) => [e.intro, ...e.bullets]), ...document.projects.flatMap((p) => [p.intro, ...p.bullets])].filter(Boolean).join('\n');
    // What a confirmed entry of the profile says counts as known here; only what this resume adds is named.
    const facts = [backed, profile.summary, ...items.flatMap((i) => [i.title, i.description, ...(i.bullets ?? [])])].filter(Boolean).join('\n');
    const claims = openClaims(text, facts, shown).map((c) => ({ line: c.line, what: c.claim }));
    return { items: checkContent({ document, content: r.content ?? {}, facts: r.facts, leftOut, claims }), steps: stepsDone(document, r.content ?? {}), document };
  }

  /** Save the user-confirmed extraction into the career profile, avoiding duplicates. */
  async importParsed(userId: string, resumeId: string, input: z.infer<typeof importSchema>) {
    const r: any = await this.db.resumes.findOne({ _id: resumeId, userId, deletedAt: null }).lean();
    if (!r) throw new NotFoundException('Resume not found');
    const parsed: ParsedResume = input.parsed ?? r.parsed;
    const verification = input.markVerified ? 'verified' : 'extracted';
    const evidence = `resume:${r.name}`;
    const counts = { profileFields: 0, experiences: 0, projects: 0, education: 0, certifications: 0, skills: 0, skippedDuplicates: 0 };

    if (input.profileFields.length) {
      const set: Record<string, unknown> = {};
      for (const f of input.profileFields) {
        const v = (parsed as any)[f];
        if (v) {
          set[f] = v;
          set[`fieldVerification.${f}`] = verification;
          counts.profileFields++;
        }
      }
      if (Object.keys(set).length) await this.db.profiles.updateOne({ userId }, { $set: set, $inc: { profileVersion: 1 } }, { upsert: true });
    }
    const existing: any[] = await this.db.items.find({ userId, deletedAt: null }).lean();
    const has = (type: string, title: string, org?: string | null) =>
      existing.some((e) => e.type === type && e.title.trim().toLowerCase() === title.trim().toLowerCase() && (!org || !e.organization || e.organization.toLowerCase() === org.toLowerCase()));
    const create = async (type: string, data: Record<string, unknown>, key: 'experiences' | 'projects' | 'education' | 'certifications') => {
      if (!String(data.title ?? '').trim()) return;
      if (has(type, data.title as string, data.organization as string)) {
        counts.skippedDuplicates++;
        return;
      }
      await this.db.items.create({ userId, type, source: 'resume', sourceRef: String(r._id), verification, evidence: [evidence], ...data });
      counts[key]++;
    };
    for (const i of input.experiences) {
      const e = parsed.experiences[i];
      if (e) await create('experience', { title: e.title, organization: e.organization, location: e.location, startDate: e.startDate, endDate: e.endDate, current: e.current, bullets: e.bullets }, 'experiences');
    }
    for (const i of input.projects) {
      const p = parsed.projects[i];
      if (p) await create('project', { title: p.title, startDate: p.startDate, endDate: p.endDate, current: !p.endDate, bullets: p.bullets, skills: p.skills }, 'projects');
    }
    for (const i of input.education) {
      const e = parsed.education[i];
      if (e) await create('education', { title: e.title, organization: e.organization, startDate: e.startDate, endDate: e.endDate, level: e.grade }, 'education');
    }
    for (const i of input.certifications) {
      const c = parsed.certifications[i];
      if (c) await create('certification', { title: c.title, organization: c.organization }, 'certifications');
    }
    const skillNames = input.skills.length ? input.skills : [];
    counts.skills = await this.profile.upsertSkills(
      userId,
      skillNames.map((n) => ({ name: n, category: parsed.skills.find((s) => s.name === n)?.category ?? skillCategory(n) })),
      'resume',
      verification,
      evidence,
    );
    await this.db.resumes.updateOne({ _id: r._id }, { status: 'reviewed' });
    await this.profile.bumpVersion(userId);
    await this.audit.log({ userId, action: 'resume.import', entity: 'resume', entityId: resumeId, meta: counts });
    return counts;
  }

  list(userId: string, kind?: string) {
    return this.db.resumes
      .find({ userId, deletedAt: null, ...(kind ? { kind } : {}) })
      .select('-history -facts')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
  }

  async get(userId: string, id: string) {
    const r = await this.db.resumes.findOne({ _id: id, userId, deletedAt: null }).lean();
    if (!r) throw new NotFoundException('Resume not found');
    return r;
  }

  /** `confirmed`: you saw where it is used. Applications and emails that were sent keep their own copy. */
  async remove(userId: string, id: string, confirmed = false) {
    const r: any = await this.db.resumes.findOne({ _id: id, userId, deletedAt: null }).select('+storagePath');
    if (!r) throw new NotFoundException('Resume not found');
    const uses = r.kind === 'version' ? await this.drafts.uses(userId, id) : [];
    if (uses.length && !confirmed) {
      throw new ConflictException({ message: `${uses.length === 1 ? 'One record uses' : `${uses.length} records use`} this resume. What was sent keeps its own copy; what is not sent yet loses this file.`, code: 'RESUME_IN_USE', uses });
    }
    await this.db.resumes.updateOne({ _id: id }, { deletedAt: new Date(), isDefault: false });
    await this.storage.remove(r.storagePath);
    await this.audit.log({ userId, action: 'resume.delete', entity: 'resume', entityId: id });
    return { ok: true };
  }

  async original(userId: string, id: string) {
    const r: any = await this.db.resumes.findOne({ _id: id, userId, kind: 'upload', deletedAt: null }).select('+storagePath');
    if (!r?.storagePath) throw new NotFoundException('File not found');
    return { buf: await this.storage.read(r.storagePath), name: r.fileName, mime: r.mime };
  }

  // ---------------- versions ----------------
  createVersion(userId: string, input: ResumeVersionInput, extra: Record<string, unknown> = {}) {
    return this.drafts.create(userId, input, extra);
  }
  updateVersion(userId: string, id: string, input: ResumeVersionInput) {
    return this.drafts.replace(userId, id, input);
  }
  approve(userId: string, id: string) {
    return this.drafts.approve(userId, id);
  }

  async setDefault(userId: string, id: string) {
    const r = await this.drafts.find(userId, id);
    if (r.archivedAt) throw new BadRequestException('An archived resume cannot be the default. Take it out of the archive first.');
    await this.db.resumes.updateMany({ userId, kind: 'version' }, { $set: { isDefault: false } });
    await this.db.resumes.updateOne({ _id: id, userId }, { $set: { isDefault: true } });
    return { ok: true };
  }

  /** Base version from every trusted profile item. */
  async versionFromProfile(userId: string, name = 'Master resume') {
    const n = await this.db.items.countDocuments({ userId, deletedAt: null, inApplications: { $ne: false }, verification: { $in: TRUSTED } });
    if (!n) throw new BadRequestException('No verified profile items yet. Verify your profile first.');
    return this.drafts.start(userId, { name, from: 'profile', type: 'general' });
  }

  /** The document of a draft or an earlier state. Unconfirmed entries are left out. */
  async buildDocument(userId: string, r: ResumeParts): Promise<ResumeDocument> {
    return (await this.drafts.build(userId, r)).document;
  }

  /** The versions with what they were built for, how well they name what posts ask for, and where they were used. */
  async studio(userId: string) {
    const versions: any[] = await this.db.resumes.find({ userId, kind: 'version', deletedAt: null }).select('name status isDefault jobId version content facts step archivedAt updatedAt createdAt').sort({ isDefault: -1, updatedAt: -1 }).limit(60).lean();
    const ids = versions.map((v) => v._id);
    const [built, used, open, fixed, files, known]: [any[], any[], any[], any[], any[], Awaited<ReturnType<ResumeService['backing']>>] = await Promise.all([

      this.db.jobs.find({ userId, _id: { $in: versions.map((v) => v.jobId).filter(Boolean) } }).select('title company requirements.requiredSkills requirements.preferredSkills').lean(),
      this.db.applications.find({ userId, deletedAt: null, resumeVersionId: { $in: versions.map((v) => v._id) }, appliedAt: { $ne: null } }).select('resumeVersionId title company appliedAt').sort({ appliedAt: -1 }).lean(),
      // What your best open jobs ask for, best match first.
      this.db.matches.aggregate([
        { $match: { userId: oid(userId) } },
        { $sort: { score: -1, _id: -1 } },
        { $limit: 200 },
        { $lookup: { from: 'jobs', localField: 'jobId', foreignField: '_id', as: 'job', pipeline: [{ $match: { hidden: { $ne: true }, status: { $nin: ['expired', 'closed'] } } }, { $project: { 'requirements.requiredSkills': 1, 'requirements.preferredSkills': 1 } }] } },
        { $unwind: '$job' },
        { $limit: 30 },
      ]),
      this.db.resumeVersions.aggregate([{ $match: { userId: oid(userId), resumeId: { $in: ids } } }, { $group: { _id: '$resumeId', number: { $max: '$number' } } }]),
      this.db.resumeExports.aggregate([{ $match: { userId: oid(userId), resumeId: { $in: ids }, usedFor: 'download' } }, { $sort: { at: -1 } }, { $group: { _id: '$resumeId', at: { $first: '$at' }, format: { $first: '$format' } } }]),
      this.backing(userId),
    ]);
    const asked = (j: any): string[] => [...(j?.requirements?.requiredSkills ?? []), ...(j?.requirements?.preferredSkills ?? [])];
    const posts = open.map((m) => asked(m.job)).filter((x) => x.length);
    const top = keywordDemand('', posts, 12).map((d) => d.skill);
    const out: Array<StudioCard & { id: string; name: string; status: string; isDefault: boolean; updatedAt: Date; builtFor: { id: string; title: string; company: string | null } | null; keywords: { found: number; total: number; pct: number | null; missing: string[]; basis: 'job' | 'matches' } | null; usedIn: number }> = [];
    const texts = new Map<string, unknown>();
    for (const v of versions) {
      const seen = v.content ? await this.review(userId, v, known) : null;
      const doc = seen ? resumeWords(seen.document) : null;
      texts.set(String(v._id), doc);
      const job = v.jobId ? built.find((j) => String(j._id) === String(v.jobId)) : null;
      const m = doc ? keywordMatch(doc, job ? asked(job) : top) : null;
      out.push({
        id: String(v._id), name: v.name, status: v.status, isDefault: !!v.isDefault, updatedAt: v.updatedAt,
        builtFor: job ? { id: String(job._id), title: job.title, company: job.company ?? null } : null,
        keywords: m && m.total ? { found: m.found.length, total: m.total, pct: m.pct, missing: m.missing, basis: job ? 'job' : 'matches' } : null,
        usedIn: used.filter((a) => String(a.resumeVersionId) === String(v._id)).length,
        application: ((a) => (a ? { id: String(a._id), title: a.title, company: a.company ?? null } : null))(used.find((a) => String(a.resumeVersionId) === String(v._id))),
        targetTitle: v.content?.targetTitle ?? job?.title ?? null, company: v.content?.company ?? job?.company ?? null, type: v.content?.type ?? (v.jobId ? 'job' : 'general'), template: { key: templateOf(v.content?.template).key, name: templateOf(v.content?.template).name },
        number: fixed.find((x) => String(x._id) === String(v._id))?.number ?? null, archived: !!v.archivedAt, step: v.step ?? 1,
        downloaded: ((x) => (x ? { at: x.at, format: x.format } : null))(files.find((x) => String(x._id) === String(v._id))),
        progress: { done: seen?.steps.filter(Boolean).length ?? 0, total: 10 },
        hints: (seen?.items ?? []).filter((i) => i.state === 'bad' || i.state === 'warn').sort((a, b) => Number(b.state === 'bad') - Number(a.state === 'bad') || b.weight - a.weight).flatMap((i) => i.findings.slice(0, 1)).slice(0, 3),
      });
    }
    const demand = keywordDemand('', posts, 10).map((d) => ({ skill: d.skill, posts: d.posts, in: out.filter((v) => keywordMatch(texts.get(v.id), [d.skill]).found.length).map((v) => v.id) }));
    return { versions: out, demand: { jobs: posts.length, skills: demand } };
  }

  /** Notes a file that was made: which version, when, how large. No text of the resume. */
  private note(userId: string, e: { resumeId?: unknown; versionId?: unknown; number?: number | null; format: string; fileName: string; buf: Buffer; usedFor?: string }) {
    const at = new Date();
    return this.db.resumeExports.create({ userId, resumeId: e.resumeId, versionId: e.versionId, number: e.number ?? undefined, format: e.format, fileName: e.fileName, size: e.buf.length, sha256: createHash('sha256').update(e.buf).digest('hex'), state: 'done', usedFor: e.usedFor ?? 'download', keep: !!e.usedFor && e.usedFor !== 'download', downloads: 1, downloadedAt: at, at });
  }

  /** A file of the draft as it is now, of one fixed version (`number`), or of the version with this id. */
  async export(userId: string, id: string, format: 'pdf' | 'docx' | 'txt', which: { number?: number; fixedId?: unknown; /** Made for something else than your own download. */ usedFor?: 'application' | 'email' } = {}) {
    const r: any = which.fixedId ? null : await this.get(userId, id);
    if (r && r.kind !== 'version') throw new BadRequestException('Only resume versions can be exported');
    const fixed = which.fixedId ? await this.drafts.fixed(userId, which.fixedId) : which.number ? await this.drafts.byNumber(userId, id, which.number) : r.status === 'approved' ? await this.drafts.latest(userId, id) : null;
    const doc: ResumeDocument = fixed?.document ?? (await this.buildDocument(userId, r));
    const { buf } = await this.files.make(userId, doc, this.drafts.look(fixed ?? r), format, (fixed ?? r).facts?.person?.photo);
    await this.audit.log({ userId, action: 'resume.export', entity: 'resume', entityId: id, meta: { format, number: fixed?.number ?? null } });
    const base = `${doc.name.replace(/\s+/g, '_')}_${String(fixed?.name ?? r.name).replace(/[^\w]+/g, '_')}`.slice(0, 80);
    const name = `${base}.${format}`;
    if (!which.usedFor) await this.note(userId, { resumeId: fixed?.resumeId ?? id, versionId: fixed?._id, number: fixed?.number, format, fileName: name, buf });
    return { buf, name, mime: format === 'pdf' ? 'application/pdf' : format === 'txt' ? 'text/plain; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  }

  /** Side-by-side diff data between two versions. */
  async compare(userId: string, a: string, b: string) {
    const [ra, rb]: any[] = await Promise.all([this.get(userId, a), this.get(userId, b)]);
    const [da, dbb] = await Promise.all([this.buildDocument(userId, ra), this.buildDocument(userId, rb)]);
    const flatSkills = (d: ResumeDocument) => d.skills.flatMap((s) => s.items);
    const sa = new Set(flatSkills(da));
    const sb = new Set(flatSkills(dbb));
    return {
      a: { id: a, name: ra.name, doc: da },
      b: { id: b, name: rb.name, doc: dbb },
      skillsAdded: [...sb].filter((s) => !sa.has(s)),
      skillsRemoved: [...sa].filter((s) => !sb.has(s)),
      summaryChanged: da.summary !== dbb.summary,
      headlineChanged: da.headline !== dbb.headline,
      changes: compareResumes(da, dbb),
    };
  }
}

/** Prefer AI values for fields the heuristic missed; keep heuristic lists when AI returns nothing. */
function mergeParsed(h: ParsedResume, a: any): ParsedResume {
  const pick = <T>(x: T | null | undefined, y: T | null | undefined) => (x ?? y ?? null) as T | null;
  return {
    fullName: pick(h.fullName, a.fullName),
    headline: pick(h.headline, a.headline),
    summary: pick(h.summary, a.summary),
    email: pick(h.email, a.email),
    phone: pick(h.phone, a.phone),
    location: pick(h.location, a.location),
    experiences: a.experiences?.length > h.experiences.length ? a.experiences.map((e: any) => ({ ...e, current: !!e.current || !e.endDate })) : h.experiences,
    projects: a.projects?.length > h.projects.length ? a.projects : h.projects,
    education: a.education?.length > h.education.length ? a.education : h.education,
    skills: [...new Map([...h.skills, ...(a.skills ?? [])].map((s: any) => [skillName(s.name).toLowerCase(), { name: skillName(s.name), category: s.category ?? skillCategory(s.name) }])).values()],
    certifications: a.certifications?.length > h.certifications.length ? a.certifications : h.certifications,
    warnings: h.warnings,
  };
}

/** Without the earlier states, which can be large. */
const slim = ({ history: _h, ...r }: any) => r;
const exportQuery = z.object({ format: z.enum(['pdf', 'docx', 'txt']).default('pdf'), number: z.coerce.number().int().min(1).optional() });
const openQuery = z.object({ number: z.coerce.number().int().min(1).optional(), state: z.string().regex(/^[a-f0-9]{24}$/).optional() }).refine((q) => !!q.number !== !!q.state, 'Name a version or a state');
const takeOverSchema = z.object({ ids: z.array(z.string().regex(/^([a-f0-9]{24}|person)$/)).min(1).max(200).optional() });
const reorderSchema = z.object({ order: resumeVersionSchema.shape.order.unwrap() });
const entrySchema = profileItemSchema.refine((i) => !extraKindMissing(i), { message: 'Choose what kind of entry this is.', path: ['category'] });
const uploadQuery = z.object({ useAi: z.enum(['true', 'false']).optional() });

@ApiTags('resumes')
@Controller('resumes')
export class ResumeController {
  constructor(private readonly svc: ResumeService) {}

  @AgentTask('resume', 'Read an uploaded resume')
  @Post('upload')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024, files: 1 } }))
  upload(@CurrentUser() u: AuthUser, @UploadedFile() file: Express.Multer.File, @Query(new ZodPipe(uploadQuery)) q: { useAi?: string }) {
    return this.svc.upload(u.id, file, q.useAi !== 'false');
  }
  @TokenScope('read')
  @Get()
  list(@CurrentUser() u: AuthUser, @Query('kind') kind?: string) {
    return this.svc.list(u.id, kind === 'upload' || kind === 'version' ? kind : undefined);
  }
  @Get('claims')
  claims(@CurrentUser() u: AuthUser) {
    return this.svc.claims(u.id);
  }
  @Get('studio')
  studio(@CurrentUser() u: AuthUser) {
    return this.svc.studio(u.id);
  }
  @Post('versions')
  createVersion(@CurrentUser() u: AuthUser, @Body(new ZodPipe(resumeVersionSchema)) body: ResumeVersionInput) {
    return this.svc.createVersion(u.id, body);
  }
  @Post('versions/from-profile')
  fromProfile(@CurrentUser() u: AuthUser) {
    return this.svc.versionFromProfile(u.id);
  }
  @Get('versions/:a/compare/:b')
  compare(@CurrentUser() u: AuthUser, @Param('a', ObjectIdPipe) a: string, @Param('b', ObjectIdPipe) b: string) {
    return this.svc.compare(u.id, a, b);
  }
  @Put('versions/:id')
  updateVersion(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(resumeVersionSchema)) body: ResumeVersionInput) {
    return this.svc.updateVersion(u.id, id, body);
  }
  @Post('versions/:id/approve')
  approve(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.approve(u.id, id);
  }
  @Post('versions/:id/default')
  setDefault(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.setDefault(u.id, id);
  }
  @Get(':id/review')
  async review(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    const { items, steps } = await this.svc.review(u.id, await this.svc.drafts.find(u.id, id));
    return { items, steps };
  }
  @Get('versions/:id/preview')
  async preview(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    const { history: _h, facts, ...r } = await this.svc.drafts.find(u.id, id);
    return { version: r, facts, ...(await this.svc.drafts.build(u.id, { content: r.content, facts })) };
  }
  @Get('versions/:id/export')
  async export(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Query(new ZodPipe(exportQuery)) q: { format: 'pdf' | 'docx' | 'txt'; number?: number }, @Res({ passthrough: true }) res: Response) {
    const f = await this.svc.export(u.id, id, q.format, { number: q.number });
    res.set({ 'Content-Type': f.mime, 'Content-Disposition': fileHeader(f.name) });
    return new StreamableFile(f.buf);
  }
  @TokenScope('read')
  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.get(u.id, id);
  }
  @Get(':id/file')
  async file(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Res({ passthrough: true }) res: Response) {
    const f = await this.svc.original(u.id, id);
    res.set({ 'Content-Type': f.mime, 'Content-Disposition': fileHeader(f.name) });
    return new StreamableFile(f.buf);
  }
  @Post()
  start(@CurrentUser() u: AuthUser, @Body(new ZodPipe(resumeCreateSchema)) b: ResumeCreate) {
    return this.svc.drafts.start(u.id, b);
  }
  @Patch(':id')
  patch(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(resumePatchSchema)) b: ResumePatch) {
    return this.svc.drafts.patch(u.id, id, b).then(slim);
  }
  @Patch(':id/sections')
  sections(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(resumePatchSchema)) b: ResumePatch) {
    return this.svc.drafts.patch(u.id, id, b).then(slim);
  }
  @Post(':id/sections/reorder')
  reorder(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(reorderSchema)) b: { order: ResumePatch['order'] }) {
    return this.svc.drafts.patch(u.id, id, { order: b.order, note: 'sections reordered' }).then(slim);
  }
  @Post(':id/entries')
  addEntry(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(entrySchema)) b: ProfileItemInput) {
    return this.svc.drafts.addEntry(u.id, id, b).then((x) => ({ ...x, resume: slim(x.resume) }));
  }
  @Patch(':id/entries/:item')
  editEntry(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Param('item', ObjectIdPipe) item: string, @Body(new ZodPipe(profileItemUpdateSchema)) b: Partial<ProfileItemInput>) {
    return this.svc.drafts.editEntry(u.id, id, item, b).then((x) => ({ ...x, resume: slim(x.resume) }));
  }
  @Patch(':id/person')
  editPerson(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(profileSchema)) b: ProfileInput) {
    return this.svc.drafts.editPerson(u.id, id, b).then(slim);
  }
  @Post(':id/duplicate')
  duplicate(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(z.object({ name: z.string().trim().max(160).optional() }))) b: { name?: string }) {
    return this.svc.drafts.duplicate(u.id, id, b.name);
  }
  @Post(':id/archive')
  archive(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(z.object({ archived: z.boolean().default(true) }))) b: { archived: boolean }) {
    return this.svc.drafts.archive(u.id, id, b.archived);
  }
  @Post(':id/approve')
  approveDraft(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.drafts.approve(u.id, id);
  }
  @Get(':id/versions')
  versions(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.drafts.versions(u.id, id);
  }
  @Get(':id/open')
  open(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Query(new ZodPipe(openQuery)) q: { number?: number; state?: string }) {
    return this.svc.drafts.open(u.id, id, q);
  }
  @Post(':id/versions/:n/restore')
  restoreVersion(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Param('n', ParseIntPipe) n: number) {
    return this.svc.drafts.restore(u.id, id, { number: n }).then(slim);
  }
  @Post(':id/states/:state/restore')
  restoreState(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Param('state', ObjectIdPipe) state: string) {
    return this.svc.drafts.restore(u.id, id, { state }).then(slim);
  }
  @Get(':id/profile-changes')
  profileChanges(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string) {
    return this.svc.drafts.profileChanges(u.id, id);
  }
  @Post(':id/profile-changes')
  takeOver(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(takeOverSchema)) b: { ids?: string[] }) {
    return this.svc.drafts.takeOver(u.id, id, b.ids).then(slim);
  }
  @Post(':id/import')
  import(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Body(new ZodPipe(importSchema)) body: z.infer<typeof importSchema>) {
    return this.svc.importParsed(u.id, id, body);
  }
  @Delete(':id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ObjectIdPipe) id: string, @Query('confirm') confirm?: string) {
    return this.svc.remove(u.id, id, confirm === 'true');
  }
}

@Module({ imports: [ProfileModule, AiModule, EvidenceModule], providers: [ResumeService, ResumeDrafts, ResumeFiles, StorageService], controllers: [ResumeFilesController, ResumeController], exports: [ResumeService, ResumeDrafts, ResumeFiles, StorageService] })
export class ResumeModule {}
